/**
 * 统一浮层栈（v1.0.0）
 *
 * 解决的问题：
 *   灯箱（MediaPreviewOverlay）和 Element Plus 弹窗（文件详情页等）原先各自往历史里压
 *   自己的「哨兵」，两边都监听 popstate。一次返回会被两套逻辑同时消费 —— 结果灯箱和
 *   叠在它上面的详情页一起关掉。
 *
 * 现在的约定：
 *   · 每一层浮层在打开时 registerLayer(id, close)，关闭时 unregisterLayer(id)；
 *   · 移动端：**整个栈只压一条历史哨兵**。一次返回只调用栈顶那一层的 close()，
 *     关完若还有层就把哨兵补回去，保证下一次返回仍然是「关一层」而不是退出页面；
 *   · 桌面端：一个 keydown 捕获监听接管 Esc，同样只关栈顶一层，并阻止事件继续冒泡，
 *     避免 Element Plus 自己的 close-on-press-escape 再关一次。
 *
 * v1.4.1.10：捕获阶段接管 Esc 会顺带吃掉「页面自己也要用 Esc」的场景
 * （记事编辑器的「退出聚焦块」就这么失效过）。需要自用 Esc 的组件用
 * registerEscPassthrough() 登记一个判定函数即可，详见该函数说明。
 *
 * 栈顺序 = 注册顺序。后注册的在上面（灯箱先开、详情页后开 → 详情页在栈顶）。
 */

/*
 * v1.1.9.1：命令式确认框（$confirm / $prompt）的关闭要调 ElMessageBox.close()。
 * 这里静态引入 Element Plus：layerStack 本来就在整个前端的最底层，EP 也早已在包里，
 * 不会多打一份；用静态引入是为了让「关一层」保持同步语义（动态 import 会滞后一拍）。
 */
import { ElMessageBox } from 'element-plus'

const MOBILE_MAX_WIDTH = 768

/**
 * 层列表：[{ id, close, esc, z, seq }]
 *   · seq = 注册序号（越大越晚打开）；
 *   · z   = 可选层级值（不传就 0），排序时先比 z 再比 seq ——
 *           Element Plus 弹窗的 z-index 是动态自增的，调用方拿得到就传进来，
 *           拿不到时「后打开的在上」这个默认口径与实际叠放顺序一致。
 */
const layers = []
/** 注册序号自增器 */
let seqCounter = 0

/** 历史里是否已经放了哨兵条目（移动端） */
let sentinel = false
/** 正在自己退哨兵，忽略随之而来的 popstate */
let selfPopping = false
/** 正在由本模块关闭某一层，用于忽略它内部再派发的 Esc */
let closing = false
/** 归还哨兵的延时句柄（见 schedulePopSentinel） */
let popTimer = null
let installed = false

/**
 * 是否需要接管「返回键」—— 统一按「触屏优先」判断。
 *
 * v1.0.4 修正：旧实现只看 `innerWidth <= 768`，而页面的「返回键回上一级目录」
 * 用的是 `matchMedia('(hover: none)')`。两套口径在三种设备上打架：
 *   · iPad（1024）、横屏手机（844）、折叠屏展开（884）—— 手里全是手指操作，
 *     浮层栈判定「桌面」→ 不压哨兵；页面判定「触屏」→ 接管返回键；
 *   · 结果就是「移动端没修好」：浮层开着按返回，灯箱不动、目录却退了一级，
 *     再按一次直接离开页面。
 * 现在与页面同口径：hover:none 一律算触屏，小屏触屏设备（触屏笔记本的平板模式）也算，
 * 桌面（有精确指针且屏宽）仍然只在按 Esc 时接管。
 */
export function isTouchLayout() {
    try {
        if (window.matchMedia && window.matchMedia('(hover: none)').matches) return true
        if (navigator.maxTouchPoints > 0 && window.innerWidth <= MOBILE_MAX_WIDTH) return true
        return window.innerWidth <= MOBILE_MAX_WIDTH
    } catch (e) {
        return false
    }
}

function pushSentinel() {
    if (sentinel || !isTouchLayout()) return
    try {
        window.history.pushState({ __gohubLayer: 1 }, '', window.location.href)
        sentinel = true
    } catch (e) {
        // 隐私模式 / 异常环境：退化为不做返回键接管
        sentinel = false
    }
}

function popSentinel() {
    if (!sentinel) return
    sentinel = false
    selfPopping = true
    /*
     * 页面自己也有 popstate 处理器（例如文件管理页的「返回上一级目录」）。
     * 这里退哨兵是程序触发的，必须打时间戳让页面在 500ms 内忽略掉这次 popstate，
     * 否则关掉浮层会顺带回上一级目录。沿用旧的全局键名，兼容既有判断。
     */
    try { window.__gohubMediaViewerPopAt = Date.now() } catch (e) { /* 忽略 */ }
    try {
        window.history.back()
    } catch (e) {
        selfPopping = false
    }
}

/**
 * 延时归还哨兵。
 * 「关掉一个浮层、紧接着又打开另一个」很常见（弹窗里点按钮换到另一个弹窗），
 * 如果一空栈就立刻 history.back()，会在两次打开之间多退一条历史，
 * 之后按返回就可能直接退出页面。这里给一个短延时窗口，窗口内又压了新层就作废。
 */
function schedulePopSentinel() {
    if (popTimer) window.clearTimeout(popTimer)
    popTimer = window.setTimeout(() => {
        popTimer = null
        if (!layers.length) popSentinel()
    }, 120)
}

function cancelPopSentinel() {
    if (!popTimer) return
    window.clearTimeout(popTimer)
    popTimer = null
}

/**
 * 按「层级从大到小」排好的层（栈顶在前）。
 *
 * v1.1.8（需求：closePageOrder）：用户要求关闭顺序按层级数值判断，而不是凭
 * 「谁先注册」。两条口径同时保留：
 *   ① 有 z-index 的按 z 排 —— Element Plus 每次打开弹窗都会自增 zIndex，最可靠；
 *   ② 都没报 z 的按注册顺序排（后打开的在上），这与灯箱/详情页的实际叠放完全一致。
 * 稳定排序：z 相同再比 seq，避免「同 z 的两层顺序随机」。
 */
function orderedLayers() {
    return layers
        .slice()
        .sort((a, b) => (b.z - a.z) || (b.seq - a.seq))
}

/**
 * v1.1.9.2：清掉「已经不在屏幕上」的层。
 *
 * 背景：backGuard 用 MutationObserver 盯 body 的 childList，给未显式登记的
 * `.el-overlay` 自动补一层。但 Element Plus 关弹窗多数是 `v-show`（只改 display），
 * 不会触发 childList 变更 —— sync() 不跑，那一层就永远留在栈里。
 * 表现：弹窗关掉后按 Esc / 边缘横滑，第一次被这个「死层」白吃（什么都不发生），
 * 文件管理页「批量选中后按 Esc 取消选中」也因此失效。
 *
 * 现在登记时可以带一个 alive 回调（见 registerLayer 的 opts.alive），
 * 每次判定栈顶 / 判断有没有层之前先剪掉死层。
 */
function pruneDead() {
    for (let i = layers.length - 1; i >= 0; i -= 1) {
        const l = layers[i]
        if (typeof l.alive !== 'function') continue
        let ok = true
        try {
            ok = l.alive() !== false
        } catch (e) {
            ok = true
        }
        if (!ok) layers.splice(i, 1)
    }
}

/** 当前最上面一层 */
function topLayer() {
    pruneDead()
    const list = orderedLayers()
    return list.length ? list[0] : null
}

/** 关掉栈顶一层；返回是否真的关掉了 */
function closeTop() {
    const top = topLayer()
    if (!top) return false
    closing = true
    try {
        top.close()
    } catch (e) {
        /* 单层关闭抛错不应影响栈本身 */
    }
    // 关闭动作通常是异步的（弹窗有动画），下一帧再放开重入保护
    window.setTimeout(() => { closing = false }, 0)
    return true
}

/**
 * 关闭「当前最上面的一层」—— 全站层叠页面的统一出口。
 *
 * v1.1.8 新增（需求原文：「创建一个 closePageOrder 函数，专门用来处理边缘滑动时
 * 关闭层叠页面顺序」）。任何页面都不必再自己判断「该关弹窗还是关灯箱」：
 *   · 移动端：边缘横滑（edgeSwipeGuard 判定为返回手势）→ 调一次，关一层；
 *   · 桌面端：Esc（本文件已经接管）→ 同样走这里。
 *
 * @param {{ silent?: boolean }} [opts] silent:true 时就算没有层也不回报（默认返回 false）
 * @returns {boolean} 是否真的关掉了一层
 */
export function closePageOrder(opts) {
    pruneDead()
    if (!layers.length) {
        if (!(opts && opts.silent)) closing = false
        return false
    }
    return closeTop()
}

/** 当前是否存在任何层叠页面（灯箱 / 弹窗 / 抽屉…） */
export function hasOpenLayer() {
    pruneDead()
    return layers.length > 0
}

/**
 * v1.1.9.2：空栈时的「返回」兜底。
 *
 * 场景：文件管理页批量选中了若干文件 / 文件夹（此时没有任何浮层），
 * 用户按 Esc 或在移动端从屏幕边缘横滑 —— 期望是「取消选中」，而不是没反应、
 * 更不是退出页面。页面把这段逻辑注册进来，浮层栈在「没有层可关」时调用它。
 *
 * 约定：回调返回 true 表示这次返回已被消费（Esc 会被阻止默认行为）。
 */
let emptyStackBackHandler = null

/** 注册空栈兜底（传 null 取消） */
export function setEmptyStackBackHandler(fn) {
    emptyStackBackHandler = typeof fn === 'function' ? fn : null
    /*
     * v1.1.9.2：这里必须自己把监听装上。
     * install() 原本只在 registerLayer() 里调用 —— 一个从没打开过弹窗的页面
     * 根本不会注册任何层，于是 Esc 监听压根不存在，「批量选中按 Esc 取消」就永远不生效。
     */
    if (emptyStackBackHandler) install()
}

/** 执行空栈兜底；返回是否消费了这次返回 */
export function runEmptyStackBack() {
    if (!emptyStackBackHandler) return false
    try {
        return emptyStackBackHandler() === true
    } catch (e) {
        return false
    }
}

/* ── v1.4.1.10：Esc「放行」白名单 ───────────────────────────── */

/**
 * 需要自己处理 Esc 的组件，在挂载时登记、卸载时注销。
 *
 * 背景：本模块在**捕获阶段**监听 Esc 并 stopPropagation / preventDefault，
 * 组件内挂在冒泡阶段的键盘监听根本收不到 —— 记事编辑器的「聚焦块按 Esc 退出」
 * 一开始就是这么失效的，当时只能在页面侧用空栈兜底转一手，属于绕路。
 *
 * 现在的约定：判定函数返回 true = 这一次 Esc 由页面自己用，
 * 模块不拦截、不关层，事件照常冒泡（组件自己的 keydown 也能收到）。
 *
 * 生效范围：**只在没有可关闭的浮层时询问**。有弹窗 / 灯箱时仍然以「先关浮层」
 * 为准，避免页面把本该关弹窗的一次 Esc 吃掉。栈顶标的 esc:false 的层本来就不拦，
 * 也不走这里。
 *
 * @param {(e: KeyboardEvent) => boolean} fn 判定函数
 * @returns {Function} 注销函数
 */
const escPassList = new Set()

export function registerEscPassthrough(fn) {
    if (typeof fn !== 'function') return () => {}
    escPassList.add(fn)
    /*
     * 与 setEmptyStackBackHandler 同理：Esc 监听只在 install() 里装，
     * 一个从没开过浮层的页面根本不会触发 install，这里得主动装一次。
     */
    install()
    return () => { escPassList.delete(fn) }
}

/** 是否有页面声明「这条 Esc 我自己用」；单个判定抛错不影响整体 */
function escPassthroughWanted(e) {
    for (const fn of escPassList) {
        try {
            if (fn(e) === true) return true
        } catch (err) {
            /* 忽略单条判定异常 */
        }
    }
    return false
}

/**
 * v1.4.1.10：DOM 兜底的「是否还有可见浮层」。
 *
 * 有些弹窗没有通过 bindDialogLayers 登记（历史组件漏了），只看 layers 会误判成「无层」。
 * 白名单一旦在这种情况下放行，页面就会抢掉本该关弹窗的那次 Esc
 * —— 实测「编辑器设置」弹窗就是：一次 Esc 同时关了弹窗又退了聚焦块。
 * 这里只认 Element Plus 的遮罩层：关闭时 display:none，打开时铺满视口，特征很稳定；
 * 用尺寸而不是 offsetParent 判断（.el-overlay 是 fixed，offsetParent 恒为 null）。
 */
function hasVisibleOverlay() {
    if (typeof document === 'undefined') return false
    let list
    try {
        list = document.querySelectorAll('.el-overlay')
    } catch (e) {
        return false
    }
    for (let i = 0; i < list.length; i += 1) {
        const el = list[i]
        try {
            const cs = window.getComputedStyle(el)
            if (cs.display === 'none' || cs.visibility === 'hidden') continue
            const r = el.getBoundingClientRect()
            if (r.width > 2 && r.height > 2) return true
        } catch (e) {
            /* 忽略单个元素异常 */
        }
    }
    return false
}

function install() {
    if (installed || typeof window === 'undefined') return
    installed = true

    /* ── 移动端：返回键 / 边缘滑动返回 ───────────────────────── */
    window.addEventListener('popstate', () => {
        if (selfPopping) {
            selfPopping = false
            return
        }
        // 不是本模块压的哨兵被退（例如页面自己的目录历史）：不理会
        if (!sentinel) return
        sentinel = false
        if (!closeTop()) return
        /*
         * 告诉页面「这次返回已被浮层消费」：浮层关掉的瞬间 hasOpenFloatingLayer()
         * 就变 false 了，不打这个时间戳页面会把它当成自己的返回键，顺手回上一级目录。
         */
        try { window.__gohubBackGuardAt = Date.now() } catch (e) { /* 忽略 */ }
        // 关掉一层后若下面还有层，把哨兵补回来（多层逐层关闭）
        window.setTimeout(() => {
            if (layers.length) pushSentinel()
        }, 80)
    })

    /* ── 桌面端：Esc 只关最上面一层 ──────────────────────────── */
    document.addEventListener('keydown', (e) => {
        if (closing) return
        if (e.key !== 'Escape' && e.keyCode !== 27) return
        pruneDead()
        /*
         * v1.1.9.2：没有浮层时，Esc 交给页面的「空栈兜底」——
         * 文件管理页批量选中状态下按 Esc = 取消选中（需求：批量选中时 Esc 取消选中）。
         */
        if (!layers.length) {
            /*
             * v1.4.1.10：页面声明「这条 Esc 我自己用」→ 原样放行。
             * 不 preventDefault、不 stopPropagation，事件继续走到组件的 keydown；
             * 判定函数通常顺手把动作做掉（见 MemoEditor 的退出聚焦块），
             * 因此焦点不在组件内部时也能生效。
             *
             * 放行前先做一次 DOM 兜底：还有没登记的可见弹窗时，Esc 仍然归它。
             */
            if (!hasVisibleOverlay() && escPassthroughWanted(e)) return
            if (runEmptyStackBack()) {
                e.preventDefault()
                e.stopPropagation()
            }
            return
        }
        const top = topLayer()
        if (!top) return
        /*
         * Element Plus 弹窗自己就吃 Esc（close-on-press-escape），而且它的处理更聪明：
         * 下拉框展开、输入法候选未结束时只收下拉不关弹窗。这类层标注 esc:false，
         * 交给组件原生处理，我们只在自定义层（灯箱等）上接管 Esc。
         */
        if (top.esc === false) return
        // 阻止组件自己的 Esc 处理再关一次下层
        e.preventDefault()
        e.stopPropagation()
        closeTop()
    }, true)

    /*
     * 布局切换时校正哨兵（v1.0.4）：
     *   · 桌面 → 触屏布局（平板转向、窗口拉窄、折叠屏合上）：如果已经有浮层开着，
     *     立刻补一条哨兵，否则接下来的返回键会直接退页面；
     *   · 触屏 → 桌面布局：把哨兵还回去，避免历史里留一条永远用不到的条目。
     */
    const syncSentinelByLayout = () => {
        if (!layers.length) return
        if (isTouchLayout()) pushSentinel()
        else if (sentinel) popSentinel()
    }
    window.addEventListener('resize', syncSentinelByLayout)
    window.addEventListener('orientationchange', syncSentinelByLayout)
}

/**
 * 注册一层浮层。
 * 重复注册同一个 id 时以最后一次为准（幂等，避免组件重复触发生成重复层）。
 *
 * @param {string} id     层标识
 * @param {Function} close 关闭该层的回调
 * @param {{ esc?: boolean }} [opts] esc:false 表示这层的 Esc 交给组件自己处理
 */
export function registerLayer(id, close, opts) {
    if (typeof window === 'undefined') return
    install()
    const i = layers.findIndex((l) => l.id === id)
    if (i >= 0) layers.splice(i, 1)
    layers.push({
        id,
        close,
        esc: !(opts && opts.esc === false),
        // v1.1.8：允许调用方上报层级（z-index），未上报时按注册顺序排
        z: Number(opts && opts.z) || 0,
        // v1.1.9.2：可选存活判定，返回 false 时这一层会被自动剪掉（见 pruneDead）
        alive: opts && typeof opts.alive === 'function' ? opts.alive : null,
        seq: ++seqCounter
    })
    // 新层压上来了：取消可能正在等待的「归还哨兵」
    cancelPopSentinel()
    pushSentinel()
}

/** 注销一层（组件自己关闭 / 卸载时调用） */
export function unregisterLayer(id) {
    const i = layers.findIndex((l) => l.id === id)
    if (i >= 0) layers.splice(i, 1)
    // 全部关完才归还哨兵，否则用户下次要按两下返回才有反应
    if (!layers.length) schedulePopSentinel()
}

/** 该层是否仍注册着 */
export function hasLayer(id) {
    return layers.some((l) => l.id === id)
}

/** 当前栈顶的 id（无层时返回空串） */
export function topLayerId() {
    const top = topLayer()
    return top ? top.id : ''
}

/** 当前层数 */
export function layerCount() {
    return layers.length
}

/**
 * v1.1.9.1 新增：把「组件里的布尔开关」批量登记成层叠页。
 *
 * 需求原文举例：「把以下的弹出页都加入到 closePageOrder()、hasOpenLayer() 函数的层叠监测中」——
 * 笔记设置、筛选、链接格式、切换实例等等，全都是 `v-model="showXxx"` 的 el-dialog，
 * 每个都手写一段 watch 太啰嗦，也容易漏掉注销（层栈里留下已卸载的层）。
 *
 * 用法：
 *   mounted()     { this._unbindLayers = bindDialogLayers(this, { settingsVisible: 'note-settings' }) }
 *   beforeUnmount(){ this._unbindLayers && this._unbindLayers() }
 *
 * 值有两种写法：
 *   · '层 id'                —— 关闭时执行 `vm[字段] = false`（适用组件自己的 data 开关）；
 *   · { id, close }          —— 关闭时执行自定义 close（适用 v-model 这类 prop，不能直接赋值，
 *                               必须 $emit('update:modelValue', false)）。
 *
 * @param {object} vm  Vue 实例
 * @param {Object<string, string|{id: string, close: Function}>} map  { 监听字段: 层定义 }
 * @returns {Function} 解绑函数（卸载时调用：摘 watch + 清掉本组件登记的所有层）
 */
export function bindDialogLayers(vm, map) {
    const fields = Object.keys(map || {})
    const ids = fields.map((key) => {
        const v = map[key]
        return typeof v === 'string' ? v : (v && v.id) || ''
    }).filter(Boolean)
    /** 取某个字段对应的关闭动作 */
    const closeOf = (key) => {
        const v = map[key]
        if (v && typeof v === 'object' && typeof v.close === 'function') return v.close
        return () => {
            try { vm[key] = false } catch (e) { /* 组件可能已销毁 */ }
        }
    }
    const unwatchers = fields.map((key) => vm.$watch(key, (open) => {
        const id = typeof map[key] === 'string' ? map[key] : (map[key] && map[key].id)
        if (!id) return
        if (open) registerLayer(id, closeOf(key))
        else unregisterLayer(id)
    }))
    // 兜底：绑定那一刻已经处于打开状态的（例如弹窗先 open 后挂载），一并登记
    fields.forEach((key) => {
        const id = typeof map[key] === 'string' ? map[key] : (map[key] && map[key].id)
        if (!id || !vm[key]) return
        registerLayer(id, closeOf(key))
    })
    return () => {
        unwatchers.forEach((unwatch) => {
            try { unwatch() } catch (e) { /* 忽略 */ }
        })
        ids.forEach((id) => unregisterLayer(id))
    }
}

/**
 * v1.1.9.1 新增：把命令式确认框（$confirm / $prompt）登记成一层。
 *
 * 这些弹层没有 v-model 可监听，只能在调用处包一层：打开时登记，Promise 结束
 * （确定或取消）时注销。关闭回调统一用 ElMessageBox.close() —— 同一时刻本项目
 * 只会挂一个确认框，语义等价于「关掉这一层」。
 *
 * @param {string} id 层 id
 * @param {Promise} promise $confirm / $prompt 返回的 Promise
 * @returns {Promise} 原 Promise（then / catch 链不受影响）
 */
export function trackMessageBox(id, promise) {
    registerLayer(id, () => {
        try {
            ElMessageBox.close()
        } catch (e) {
            /* 已经关掉了 */
        }
    })
    const release = () => unregisterLayer(id)
    return promise.then(
        (res) => { release(); return res; },
        (err) => { release(); return Promise.reject(err) }
    )
}

