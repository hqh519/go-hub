<template>
    <!--
        文档树（v1.3.9.1，原「记事树」）
        ----------------------------------------------------------------------------
        模型从「目录 + 笔记」合并成「文档节点」：每个节点本身就是一篇笔记，
        同时可以无限嵌套子笔记。树是一次拉全的扁平数组，前端按 parentId 组树。

        5 个一级节点（笔记 / 日记 / 札记 / 灵感 / 模板）由服务端保证存在，
        这里只负责展示与打标：不可拖拽、不可改名、不可删除。

        v1.3.9.1 新增：
          · 顶部「一键收起/展开全部层级」+「节点设置」；
          · 每个目录节点前的「收起/展开当前子树」；
          · 更多菜单：新建子页（同类型直建）、移动、升级；
          · 节点设置（行高 / 关系线 / 目录图标 / 各类型页图标）。
    -->
    <div class="mt-root">
        <div class="mt-head">
            <!-- v1.4.1.1（需求）：聚焦节点后顶部给出「退出聚焦」 -->
            <button v-if="focusId" type="button" class="mt-focus-exit" :title="$t('memo.exitFocus')" @click="clearFocus">
                <font-awesome-icon icon="times" />
                <span>{{ $t('memo.exitFocus') }}</span>
            </button>
            <span v-else class="mt-title">{{ $t('memo.treeTitle') }}</span>
            <div class="mt-head-actions">
                <!-- 一键收起 / 展开全部层级 -->
                <button
                    type="button"
                    class="mt-add"
                    :title="allExpanded ? $t('memo.collapseAll') : $t('memo.expandAll')"
                    @click="toggleAll"
                >
                    <font-awesome-icon :icon="allExpanded ? 'angles-up' : 'angles-down'" />
                </button>
                <!-- 节点设置 -->
                <button type="button" class="mt-add" :title="$t('memo.nodeSettings')" @click="openNodeSettings">
                    <font-awesome-icon icon="sliders-h" />
                </button>
                <!--
                    v1.3.9.1（需求）：回收站从树底部移到顶部栏「节点设置」右侧，改成图标形式。
                    进入回收站时按钮保持高亮，与树里原来的「回收站」条目同一语义。
                -->
                <button
                    type="button"
                    class="mt-add"
                    :class="{ 'is-trash-active': active === '__trash' }"
                    :title="$t('memo.trash')"
                    @click="$emit('trash')"
                >
                    <font-awesome-icon icon="trash" />
                </button>
            </div>
        </div>

        <div class="mt-search">
            <font-awesome-icon icon="search" class="mt-search-icon" />
            <input
                v-model="search"
                class="mt-search-input"
                type="text"
                :placeholder="$t('memo.searchPlaceholder')"
                @input="applyFilter"
            />
            <button v-if="search" type="button" class="mt-search-clear" @click="clearSearch">
                <font-awesome-icon icon="times" />
            </button>
        </div>

        <div
            class="mt-tree"
            :class="{ 'show-lines': settings.showLines }"
            :style="{ '--mt-row-h': settings.rowHeight + 'px', '--mt-font-size': settings.fontSize + 'px' }"
        >
            <el-tree
                :key="treeKey"
                ref="tree"
                :data="treeData"
                node-key="id"
                :indent="0"
                :props="{ label: 'title', children: 'children' }"
                :expand-on-click-node="false"
                :default-expanded-keys="defaultExpanded"
                :current-node-key="currentKey"
                highlight-current
                draggable
                :allow-drag="allowDrag"
                :allow-drop="allowDrop"
                :empty-text="$t('memo.empty')"
                @node-click="onTreeRowClick"
                @node-drop="onNodeDrop"
                @node-expand="onExpand"
                @node-collapse="onCollapse"
            >
                <template #default="{ node, data }">
                    <div
                        class="mt-node"
                        :class="{ 'is-current': data.id === active, 'is-system': data.isSystem }"
                        @contextmenu.prevent.stop="openCtxMenu($event, data)"
                        @pointerdown="onNodePressStart($event, data)"
                        @pointermove.passive="onNodePressMove"
                        @pointerup="onNodePressEnd"
                        @pointercancel="onNodePressEnd"
                    >
                        <span class="mt-node-main" @click.stop="onNodeClick(data, $event)">
                            <font-awesome-icon :icon="iconOf(data)" class="mt-node-icon" />
                            <span class="mt-name" :title="data.title">{{ data.title || $t('memo.untitled') }}</span>
                        </span>
                        <!-- 子孙总数：空节点不显示，避免一排 0 抢注意力 -->
                        <span v-if="data.totalCount" class="mt-count">{{ data.totalCount }}</span>
                        <!-- 目录节点：一键收起 / 展开当前目录下全部子级（放在「更多菜单」前） -->
                        <button
                            v-if="hasChildren(data)"
                            type="button"
                            class="mt-node-act"
                            :title="node.expanded ? $t('memo.collapseChildren') : $t('memo.expandChildren')"
                            @pointerdown.stop
                            @mousedown.stop
                            @touchstart.stop
                            @click.stop="toggleSubtree(data, node)"
                        >
                            <font-awesome-icon :icon="node.expanded ? 'angles-up' : 'angles-down'" />
                        </button>
                        <el-dropdown
                            :trigger="isDesktop ? 'hover' : 'click'"
                            class="mt-node-more"
                            :class="{ 'is-leaf': !hasChildren(data) }"
                            popper-class="mt-more-popper"
                            @command="(cmd) => onCommand(cmd, data)"
                            @pointerdown.stop
                            @mousedown.stop
                            @touchstart.stop
                            @click.stop
                        >
                            <button type="button" class="mt-more-btn" @click.stop>
                                <font-awesome-icon icon="ellipsis-v" />
                            </button>
                            <template #dropdown>
                                <el-dropdown-menu>
                                    <!-- v1.4.1.1（需求）：菜单补「编辑节点」「聚焦节点」，两个「查看 / 新建」改叫「子级」 -->
                                    <el-dropdown-item command="edit">
                                        {{ $t('memo.editNode') }}
                                    </el-dropdown-item>
                                    <el-dropdown-item v-if="hasChildren(data)" command="view">
                                        {{ $t('memo.viewNode') }}
                                    </el-dropdown-item>
                                    <el-dropdown-item command="child">
                                        {{ $t('memo.newChildNote') }}
                                    </el-dropdown-item>
                                    <el-dropdown-item v-if="hasChildren(data)" command="focus" divided>
                                        {{ $t('memo.focusNode') }}
                                    </el-dropdown-item>
                                    <el-dropdown-item command="rename" :disabled="data.isSystem">
                                        {{ $t('memo.rename') }}
                                    </el-dropdown-item>
                                    <el-dropdown-item command="move" :disabled="data.isSystem">
                                        {{ $t('memo.moveNode') }}
                                    </el-dropdown-item>
                                    <el-dropdown-item command="promote" :disabled="data.isSystem || !data.parentId">
                                        {{ $t('memo.promoteNode') }}
                                    </el-dropdown-item>
                                    <!-- v1.4.2（需求）：节点（含下级）整体搬到另一个实例 -->
                                    <el-dropdown-item command="changeInstance" :disabled="data.isSystem">
                                        {{ $t('article.changeInstance') }}
                                    </el-dropdown-item>
                                    <el-dropdown-item command="delete" divided :disabled="data.isSystem">
                                        {{ $t('memo.deleteNode') }}
                                    </el-dropdown-item>
                                </el-dropdown-menu>
                            </template>
                        </el-dropdown>
                    </div>
                </template>
            </el-tree>
        </div>

        <!-- ============ 节点设置 ============ -->
        <el-dialog
            v-model="nodeSettingsVisible"
            :title="$t('memo.nodeSettingsTitle')"
            width="480px"
            append-to-body
            class="mt-settings-dialog"
        >
            <div class="mts-row">
                <label class="mts-label">{{ $t('memo.nodeRowHeight') }}</label>
                <el-input-number v-model="settingsDraft.rowHeight" :min="22" :max="64" :step="2" controls-position="right" size="small" />
                <span class="mts-unit">px</span>
            </div>
            <!-- v1.4.1.12（需求）：节点字号 —— 控制节点名称的字号，默认显示当前字号 -->
            <div class="mts-row">
                <label class="mts-label">{{ $t('memo.nodeFontSize') }}</label>
                <el-input-number v-model="settingsDraft.fontSize" :min="10" :max="24" :step="1" controls-position="right" size="small" />
                <span class="mts-unit">px</span>
            </div>
            <div class="mts-row">
                <label class="mts-label">{{ $t('memo.nodeShowLines') }}</label>
                <el-switch v-model="settingsDraft.showLines" size="small" />
            </div>
            <!-- v1.4.1.1（需求）：点目录节点只展开一级，而不是打开这篇记事 -->
            <div class="mts-row">
                <label class="mts-label">{{ $t('memo.nodeClickFolderExpand') }}</label>
                <el-switch v-model="settingsDraft.clickFolderExpand" size="small" />
            </div>
            <div class="mts-section-title">{{ $t('memo.nodeFolderIcon') }}</div>
            <el-select v-model="settingsDraft.folderIcon" size="small" class="mts-select">
                <!--
                    v1.3.9.1（需求）：选中值也要显示出图标来，不要只显示名称。
                    空串会被 el-select 当成「未选择」而显示 placeholder，所以草稿层用
                    DEFAULT_PICK 这个哨兵值代表「默认图标」，保存时再转回空串。
                -->
                <template #label>
                    <span class="mts-opt">
                        <font-awesome-icon :icon="iconOfDraft(settingsDraft.folderIcon, 'folder-open')" />
                        {{ settingsDraft.folderIcon === DEFAULT_PICK ? $t('memo.nodeDefaultIcon') : settingsDraft.folderIcon }}
                    </span>
                </template>
                <el-option :label="$t('memo.nodeDefaultIcon')" :value="DEFAULT_PICK">
                    <span class="mts-opt"><font-awesome-icon icon="folder-open" /> {{ $t('memo.nodeDefaultIcon') }}</span>
                </el-option>
                <el-option v-for="ic in iconChoices" :key="'f-' + ic" :label="ic" :value="ic">
                    <span class="mts-opt"><font-awesome-icon :icon="ic" /> {{ ic }}</span>
                </el-option>
            </el-select>
            <div class="mts-section-title">{{ $t('memo.nodeTypeIconSection') }}</div>
            <div v-for="d in docTypes" :key="'ti-' + d.key" class="mts-row">
                <label class="mts-label">{{ $t(d.label) }}</label>
                <el-select v-model="settingsDraft.typeIcons[d.key]" size="small" class="mts-select">
                    <template #label>
                        <span class="mts-opt">
                            <font-awesome-icon :icon="iconOfDraft(settingsDraft.typeIcons[d.key], d.icon)" />
                            {{ settingsDraft.typeIcons[d.key] === DEFAULT_PICK ? $t('memo.nodeDefaultIcon') : settingsDraft.typeIcons[d.key] }}
                        </span>
                    </template>
                    <el-option :label="$t('memo.nodeDefaultIcon')" :value="DEFAULT_PICK">
                        <span class="mts-opt"><font-awesome-icon :icon="d.icon" /> {{ $t('memo.nodeDefaultIcon') }}</span>
                    </el-option>
                    <el-option v-for="ic in iconChoices" :key="'t-' + d.key + '-' + ic" :label="ic" :value="ic">
                        <span class="mts-opt"><font-awesome-icon :icon="ic" /> {{ ic }}</span>
                    </el-option>
                </el-select>
            </div>
            <template #footer>
                <el-button size="small" @click="nodeSettingsVisible = false">{{ $t('common.cancel') }}</el-button>
                <el-button size="small" type="primary" :loading="nodeSettingsSaving" @click="saveNodeSettingsDlg">
                    {{ $t('common.confirm') }}
                </el-button>
            </template>
        </el-dialog>

        <!-- ============ 移动到其他节点 ============ -->
        <el-dialog
            v-model="moveVisible"
            :title="$t('memo.moveTitle')"
            width="420px"
            append-to-body
            class="mt-move-dialog"
        >
            <p class="mt-move-tip">{{ $t('memo.moveTip') }}</p>
            <el-select v-model="moveTargetId" size="small" class="mt-move-select" :placeholder="$t('memo.movePick')">
                <el-option :label="$t('memo.moveRoot')" value="" />
                <el-option
                    v-for="c in moveCandidates"
                    :key="'mv-' + c.id"
                    :label="c.label"
                    :value="c.id"
                />
            </el-select>
            <template #footer>
                <el-button size="small" @click="moveVisible = false">{{ $t('common.cancel') }}</el-button>
                <el-button size="small" type="primary" :loading="moveSaving" @click="confirmMove">
                    {{ $t('common.confirm') }}
                </el-button>
            </template>
        </el-dialog>

        <!--
            v1.4.1.7（需求）：节点右键 / 长按菜单。
            桌面端右键、移动端长按同一个节点都会弹这里；遮罩点一下即收。
            v1.4.1.12（需求）：移动端长按弹出的菜单会立马消失 —— 原因是同一次长按手势的
            尾巴（安卓 ~500ms 的 contextmenu、手指抬起后合成的 click）会落在刚铺上的遮罩上，
            等于自己把自己关掉。所以遮罩上不再挂 click / contextmenu，关闭统一走
            onDocPointerDown（新的一次按下）+ 滚动 + 拖动；长按手势的尾巴不会命中这里。
            v1.4.1.13（需求）：关掉菜单后再次长按弹不出来 —— 长按改用 pointer 事件，
            每次按下都重置计时器与坐标；「吃掉一次 click」改成时间戳，过期自动失效。
        -->
        <teleport to="body">
            <div
                v-if="ctxMenu.open"
                class="mt-ctx-mask"
                @wheel.passive="onCtxMaskWheel"
                @touchstart.passive="onCtxMaskTouchStart"
                @touchmove.passive="onCtxMaskTouchMove"
            ></div>
            <div
                v-if="ctxMenu.open"
                class="mt-ctx"
                :style="{ left: `${ctxMenu.x}px`, top: `${ctxMenu.y}px` }"
                @contextmenu.prevent
            >
                <div class="mt-ctx-title">{{ ctxMenu.title || $t('memo.untitled') }}</div>
                <!--
                    v1.4.1.12（需求）：顺序调整为
                    在新标签页打开 → 编辑节点 → 新建节点 → 聚焦节点 → 查看子级 → 重命名 → 删除。
                -->
                <button type="button" class="mt-ctx-item" @click="ctxAction('newtab')">
                    <font-awesome-icon icon="arrow-up-right-from-square" />
                    <span>{{ $t('memo.openInNewTab') }}</span>
                </button>
                <button type="button" class="mt-ctx-item" @click="ctxAction('open')">
                    <font-awesome-icon icon="pen-to-square" />
                    <span>{{ $t('memo.editNode') }}</span>
                </button>
                <button type="button" class="mt-ctx-item" @click="ctxAction('child')">
                    <font-awesome-icon icon="plus" />
                    <span>{{ $t('memo.newChildNote') }}</span>
                </button>
                <button v-if="ctxMenu.hasChildren" type="button" class="mt-ctx-item" @click="ctxAction('focus')">
                    <font-awesome-icon icon="crosshairs" />
                    <span>{{ $t('memo.focusNode') }}</span>
                </button>
                <button v-if="ctxMenu.hasChildren" type="button" class="mt-ctx-item" @click="ctxAction('view')">
                    <font-awesome-icon icon="list" />
                    <span>{{ $t('memo.viewNode') }}</span>
                </button>
                <button type="button" class="mt-ctx-item" :disabled="ctxMenu.isSystem" @click="ctxAction('rename')">
                    <font-awesome-icon icon="i-cursor" />
                    <span>{{ $t('memo.rename') }}</span>
                </button>
                <button type="button" class="mt-ctx-item is-danger" :disabled="ctxMenu.isSystem" @click="ctxAction('delete')">
                    <font-awesome-icon icon="trash" />
                    <span>{{ $t('memo.deleteNode') }}</span>
                </button>
            </div>
        </teleport>

        <!-- v1.4.2（需求）：节点「更改实例」的接收实例面板 -->
        <ChangeInstanceDialog
            v-model="changeInstanceVisible"
            :instance-id="instanceId"
            :title="$t('article.changeInstanceTitle')"
            :tip="$t('article.changeInstanceTip', { name: changeInstanceName || '—' })"
            @pick="doChangeInstance"
        />
    </div>
</template>

<script>
import { ElMessage, ElMessageBox } from 'element-plus';
import ChangeInstanceDialog from '@/components/ChangeInstanceDialog.vue';
import {
    fetchTree, fetchNodeSettings, saveNodeSettings as apiSaveNodeSettings,
    renameNode, moveNode, reorderNodes, promoteNode, trashNote, changeNoteInstance,
} from '@/utils/memoApi';
import {
    DOC_TYPES, ICON_CHOICES, DEFAULT_NODE_SETTINGS, normalizeNodeSettings, iconForNode,
} from '@/utils/memoNodeSettings';

export default {
    name: 'MemoTree',
    components: { ChangeInstanceDialog },
    props: {
        /** 当前选中的节点 id；'__trash' 表示回收站 */
        active: { type: String, default: '' },
        instanceId: { type: String, default: '' },
    },
    emits: ['select', 'create', 'create-child', 'changed', 'trash', 'loaded', 'node-settings-changed', 'view-node'],
    data() {
        return {
            nodes: [],
            roots: [],
            search: '',
            /** 传给 el-tree 的静态 default-expanded-keys（只在重建时生效，不做响应式受控） */
            defaultExpanded: [],
            /** 记住用户手动展开的层级（reload 后恢复） */
            openKeys: [],
            /** 强制重建树用的 key：改动展开集合时 +1，让 default-expanded-keys 精确生效 */
            treeKey: 0,
            treeInited: false,
            /** 节点设置 */
            settings: { ...DEFAULT_NODE_SETTINGS, typeIcons: { ...DEFAULT_NODE_SETTINGS.typeIcons } },
            nodeSettingsVisible: false,
            nodeSettingsSaving: false,
            settingsDraft: { ...DEFAULT_NODE_SETTINGS, typeIcons: { ...DEFAULT_NODE_SETTINGS.typeIcons } },
            /** 草稿里代表「默认图标」的哨兵值（空串会被 el-select 当成未选择而显示 placeholder） */
            DEFAULT_PICK: '__default__',
            /** 移动 */
            /** v1.4.1.1（需求）：聚焦节点 —— 非空时树只显示该节点及其子级 */
            focusId: '',
            focusTitle: '',
            /** v1.4.1.7（需求）：节点右键 / 长按菜单 */
            ctxMenu: { open: false, x: 0, y: 0, id: '', title: '', isSystem: false, hasChildren: false },
            /** 桌面端「更多菜单」鼠标移上去就展开（移动端保持点击） */
            isDesktop: true,
            moveVisible: false,
            moveSaving: false,
            moveTargetId: '',
            moveNode: null,
            /*
             * v1.4.2.1（修复：点了「更改实例」没反应）
             * 上一版只在 methods 里给这三个字段赋值，忘了在 data 里声明 ——
             * Options API 不会把「运行时新加的属性」变成响应式的，
             * 于是 v-model 绑的 changeInstanceVisible 永远是 undefined，弹窗自然不出现。
             */
            changeInstanceVisible: false,
            changeInstanceId: '',
            changeInstanceName: '',
            docTypes: DOC_TYPES,
            iconChoices: ICON_CHOICES.filter(Boolean),
        };
    },
    computed: {
        currentKey() {
            return this.active && this.active !== '__trash' ? this.active : undefined;
        },
        /**
         * 是否处于「已展开」态 —— 决定顶部按钮下一次是收起还是展开。
         * v1.3.9.1（需求）：只要有一个节点目录处于打开状态，按钮就显示已展开模式
         * （点击一键收起全部层级）；全部收起后再点击才是一键展开。
         */
        allExpanded() {
            const parents = this.nodes.filter((n) => this.childrenOf(n.id).length);
            if (!parents.length) return false;
            return parents.some((n) => this.openKeys.includes(n.id));
        },
        /** 搜索时只保留「命中的节点 + 它的祖先链」 */
        treeData() {
            const keyword = this.search.trim().toLowerCase();
            if (!keyword) return this.buildTree();
            const hit = new Set();
            for (const n of this.nodes) {
                if (String(n.title || '').toLowerCase().includes(keyword)) hit.add(n.id);
            }
            const keep = new Set(hit);
            const byId = new Map(this.nodes.map((n) => [n.id, n]));
            for (const id of hit) {
                let p = byId.get(id)?.parentId || '';
                let guard = 0;
                while (p && !keep.has(p) && byId.has(p) && guard < 500) {
                    keep.add(p);
                    p = byId.get(p).parentId || '';
                    guard += 1;
                }
            }
            return this.buildTree(this.nodes.filter((n) => keep.has(n.id)));
        },
        /** 移动弹窗的候选节点（排除自身及整棵子树，避免形成环） */
        moveCandidates() {
            const moving = this.moveNode;
            const excluded = moving ? new Set(this.subtreeIdsOf(moving.id)) : new Set();
            const byId = new Map(this.nodes.map((n) => [n.id, n]));
            const pathOf = (n) => {
                const parts = [String(n.title || this.$t('memo.untitled'))];
                let p = String(n.parentId || '');
                let guard = 0;
                while (p && byId.has(p) && guard < 200) {
                    parts.unshift(String(byId.get(p).title || this.$t('memo.untitled')));
                    p = String(byId.get(p).parentId || '');
                    guard += 1;
                }
                return parts.join(' / ');
            };
            return this.nodes
                .filter((n) => !excluded.has(n.id))
                .map((n) => ({ id: n.id, label: pathOf(n) }))
                .sort((a, b) => a.label.localeCompare(b.label, 'zh'));
        },
    },
    watch: {
        instanceId() {
            /* v1.4.1.7：换实例后展开状态要从该实例自己那份记忆里重新读 */
            this.treeInited = false;
            this.openKeys = [];
            this.reload();
        },
    },
    mounted() {
        this.syncDesktop();
        window.addEventListener('resize', this.syncDesktop);
        /* v1.4.1.13：点菜单之外关闭（捕获阶段，先于页面上的其它点击处理） */
        document.addEventListener('pointerdown', this.onDocPointerDown, true);
        this.reload();
    },
    beforeUnmount() {
        window.removeEventListener('resize', this.syncDesktop);
        document.removeEventListener('pointerdown', this.onDocPointerDown, true);
        document.removeEventListener('scroll', this.onGlobalScrollClose, true);
        this.clearLongPress();
    },
    methods: {
        /** 子节点 id 列表（按扁平 nodes 算） */
        childrenOf(id) {
            return this.nodes.filter((n) => String(n.parentId || '') === String(id));
        },
        /** 含自身的整棵子树 id 列表 */
        subtreeIdsOf(id) {
            const out = new Set([String(id)]);
            let changed = true;
            let guard = 0;
            while (changed && guard < 200) {
                changed = false;
                guard += 1;
                for (const n of this.nodes) {
                    const pid = String(n.parentId || '');
                    if (out.has(pid) && !out.has(n.id)) {
                        out.add(n.id);
                        changed = true;
                    }
                }
            }
            return [...out];
        },
        hasChildren(data) {
            return (Array.isArray(data.children) && data.children.length > 0) || this.childrenOf(data.id).length > 0;
        },
        iconOf(n) {
            return iconForNode(n, this.settings);
        },
        buildTree(source) {
            const list = (source || this.nodes).slice();
            const byParent = new Map();
            for (const n of list) {
                const key = n.parentId || '';
                if (!byParent.has(key)) byParent.set(key, []);
                byParent.get(key).push(n);
            }
            const sortFn = (a, b) => (a.sort || 0) - (b.sort || 0) || (a.createdAt || 0) - (b.createdAt || 0);
            const make = (parentId, depth) => {
                const rows = (byParent.get(parentId) || []).slice().sort(sortFn);
                return rows.map((n) => ({
                    ...n,
                    children: depth < 60 ? make(n.id, depth + 1) : [],
                }));
            };
            /*
             * v1.4.1.1（需求：聚焦节点）：只把被聚焦的节点当作唯一的一级目录，
             * 它的子孙照常往下挂 —— 树的其他分支整棵不出现。
             */
            if (this.focusId) {
                const focus = list.find((n) => String(n.id) === String(this.focusId));
                if (focus) return [{ ...focus, children: make(focus.id, 1) }];
            }
            const roots = make('', 0);
            // 系统节点按 笔记/日记/札记/灵感/模板 的固定顺序排，其余按 sort
            const order = { 笔记: 0, 日记: 1, 札记: 2, 灵感: 3, 模板: 4 };
            roots.sort((a, b) => {
                const ai = a.isSystem ? order[a.title] ?? 9 : 99;
                const bi = b.isSystem ? order[b.title] ?? 9 : 99;
                if (ai !== bi) return ai - bi;
                return sortFn(a, b);
            });
            return roots;
        },
        /** 用「重建树」的方式精确设置展开集合，避免受控 default-expanded-keys 抖动 */
        applyExpandedKeys(keys) {
            this.openKeys = [...new Set(keys)];
            this.defaultExpanded = this.openKeys.slice();
            this.treeKey += 1;
            this.saveOpenKeys();
        },
        /* ---------------- v1.4.1.7（需求）：展开状态记忆 ---------------- */
        /**
         * 展开 / 收起状态存 localStorage，按实例隔离。
         * 之前只存在组件内存里，刷新页面后回到「只展开五个一级节点」的初始状态，
         * 深层目录每次都要重新点开。
         */
        openKeysStoreKey() {
            return `gohub_memo_open_nodes:${this.instanceId || 'default'}`;
        },
        readOpenKeys() {
            try {
                const raw = localStorage.getItem(this.openKeysStoreKey());
                if (raw === null) return null;
                const arr = JSON.parse(raw);
                if (!Array.isArray(arr)) return null;
                const exists = new Set(this.nodes.map((n) => String(n.id)));
                return arr.map((x) => String(x)).filter((id) => exists.has(id));
            } catch (e) {
                return null;
            }
        },
        saveOpenKeys() {
            try {
                localStorage.setItem(this.openKeysStoreKey(), JSON.stringify(this.openKeys));
            } catch (e) {
                /* 隐私模式 / 配额满：记不住就记不住，不影响功能 */
            }
        },
        async reload() {
            try {
                const [r, s] = await Promise.all([fetchTree(), fetchNodeSettings().catch(() => null)]);
                this.nodes = Array.isArray(r?.nodes) ? r.nodes : [];
                this.roots = Array.isArray(r?.roots) ? r.roots : [];
                if (s) {
                    this.settings = normalizeNodeSettings(s);
                    this.$emit('node-settings-changed', this.settings);
                }
                if (!this.treeInited) {
                    this.treeInited = true;
                    /* v1.4.1.7（需求）：优先用上次记住的展开状态，没有记忆才默认展开五个一级节点 */
                    const saved = this.readOpenKeys();
                    this.openKeys = saved !== null ? saved : this.roots.map((x) => x.id).filter(Boolean);
                    this.saveOpenKeys();
                }
                this.defaultExpanded = this.openKeys.slice();
                this.treeKey += 1;
                this.$emit('loaded', { nodes: this.nodes, roots: this.roots, nodeSettings: this.settings });
            } catch (e) {
                ElMessage.error(e?.message || this.$t('memo.loadFail'));
            }
        },
        onExpand(data) {
            if (data?.id && !this.openKeys.includes(data.id)) {
                this.openKeys.push(data.id);
                this.saveOpenKeys();
            }
        },
        onCollapse(data) {
            if (!data?.id) return;
            /*
             * v1.4.1.7：重建树（treeKey+1）/ 搜索过滤时，el-tree 会对旧节点补发一次
             * node-collapse，数据对象已经不是当前树上的那个了。若不拦掉，
             * 每次刷新都会把记住的展开集合清空成 []。
             * 只认「当前树上同一个节点对象」发出的事件。
             */
            const store = this.$refs.tree && this.$refs.tree.store;
            const nm = store && store.nodesMap ? store.nodesMap[data.id] : null;
            if (!nm || nm.data !== data) return;
            this.openKeys = this.openKeys.filter((id) => id !== data.id);
            this.saveOpenKeys();
        },
        /**
         * 直接改 el-tree 内部节点的 expanded（带 collapse-transition 过渡），
         * 不再重建整棵树 —— v1.3.9.1（需求）：一键收起 / 展开的动作要柔和，
         * 重建树的方式是「整棵瞬间消失 / 出现」，观感生硬且会把滚动位置打回去。
         */
        setSubtreeExpanded(ids, expanded) {
            const store = this.$refs.tree && this.$refs.tree.store;
            if (!store || !store.nodesMap) return false;
            const walk = (id) => {
                const nm = store.nodesMap[id];
                if (nm) nm.expanded = expanded;
                for (const c of this.childrenOf(id)) walk(c.id);
            };
            for (const id of ids) walk(id);
            return true;
        },
        /** 一键收起 / 展开全部层级 */
        toggleAll() {
            if (this.allExpanded) {
                const parents = this.nodes.filter((n) => this.childrenOf(n.id).length).map((n) => n.id);
                if (!this.setSubtreeExpanded(parents, false)) this.applyExpandedKeys([]);
                this.openKeys = [];
            } else {
                const all = this.nodes.map((n) => n.id);
                if (!this.setSubtreeExpanded(all, true)) this.applyExpandedKeys(all);
                this.openKeys = [...all];
            }
            this.saveOpenKeys();
        },
        /** 一键收起 / 展开当前目录下的全部子级（v1.3.9.1：改为过渡动画，不再重建树） */
        toggleSubtree(data, node) {
            const ids = this.subtreeIdsOf(data.id);
            const isOpen = !!(node && node.expanded);
            if (!this.setSubtreeExpanded([data.id], !isOpen)) {
                // 取不到 tree store（极端时序）时退回重建方式，保证功能不失效
                if (isOpen) this.applyExpandedKeys(this.openKeys.filter((id) => !ids.includes(id)));
                else this.applyExpandedKeys([...this.openKeys, ...ids]);
                return;
            }
            if (isOpen) this.openKeys = this.openKeys.filter((id) => !ids.includes(id));
            else this.openKeys = [...new Set([...this.openKeys, ...ids])];
            this.saveOpenKeys();
        },
        /** 新建 / 跳转后把目标节点的祖先链展开，否则它藏在收起的层级里看不见 */
        revealNode(id) {
            const byId = new Map(this.nodes.map((n) => [n.id, n]));
            const add = [];
            let cur = byId.get(id)?.parentId || '';
            let guard = 0;
            while (cur && guard < 500) {
                add.push(cur);
                cur = byId.get(cur)?.parentId || '';
                guard += 1;
            }
            const need = add.filter((x) => !this.openKeys.includes(x));
            if (need.length) this.applyExpandedKeys([...this.openKeys, ...need]);
        },
        applyFilter() {
            // 搜索时把所有保留节点临时展开，保证命中项与祖先链都可见
            if (this.search.trim()) {
                this.defaultExpanded = this.nodes.map((n) => n.id);
            } else {
                this.defaultExpanded = this.openKeys.slice();
            }
            this.treeKey += 1;
            this.$nextTick(() => {
                const el = this.$refs.tree;
                if (el && el.setCurrentKey) el.setCurrentKey(this.currentKey);
            });
        },
        clearSearch() {
            this.search = '';
            this.applyFilter();
        },
        syncDesktop() {
            this.isDesktop = window.innerWidth > 900;
        },
        /**
         * v1.4.1.1（需求）：节点设置里开了「点击目录节点展开子级」后，
         * 点有子级的目录只展开 / 收起一级，不再跳去打开这篇记事。
         */
        /*
         * v1.4.2（需求）：「更多菜单」按钮在移动端点击时连带把节点折叠了。
         * el-tree 的 node-click 是绑在整行上的，行内小按钮的 click 偶尔仍会冒上来；
         * 这里统一从事件目标判断 —— 命中「更多菜单 / 展开子级」就直接返回，
         * 让这两个按钮只做自己的事（折叠 / 弹菜单）。
         */
        onTreeRowClick(data, node, event) {
            if (this.isRowAction(event)) return;
            this.onNodeClick(data, event);
        },
        isRowAction(event) {
            const t = event && event.target;
            return !!(t && t.closest && t.closest('.mt-node-more, .mt-more-btn, .mt-node-act'));
        },
        onNodeClick(data, event) {
            if (this.isRowAction(event)) return;
            /*
             * v1.4.1.13：长按弹出的菜单吃掉随后那一次 click，避免又跳去打开记事。
             * 用时间戳而不是布尔标记 —— 安卓长按常常不补发 click，布尔标记会一直挂着，
             * 导致下一次正常点击节点没反应。时间戳过期自动失效。
             */
            if (Date.now() < (this._swallowClickUntil || 0)) return;
            if (this.settings.clickFolderExpand && this.hasChildren(data)) {
                const store = this.$refs.tree && this.$refs.tree.store;
                const nm = store && store.nodesMap ? store.nodesMap[data.id] : null;
                if (nm) {
                    nm.expanded = !nm.expanded;
                    if (nm.expanded) {
                        if (!this.openKeys.includes(data.id)) this.openKeys.push(data.id);
                    } else {
                        this.openKeys = this.openKeys.filter((id) => id !== data.id);
                    }
                    this.saveOpenKeys();
                    return;
                }
            }
            this.$emit('select', data.id);
        },

        /* ---------------- v1.4.1.7（需求）：节点右键 / 长按菜单 ---------------- */

        /** 桌面端右键：在鼠标位置弹菜单 */
        openCtxMenu(event, data) {
            if (!data?.id) return false;
            this.showCtxAt(event?.clientX || 0, event?.clientY || 0, data);
            return false;
        },
        /** 把菜单摆在鼠标 / 手指位置，并夹进视口，贴边不会溢出 */
        showCtxAt(x, y, data) {
            const w = 176;
            const h = 250;
            const left = Math.max(6, Math.min(Number(x) || 0, window.innerWidth - w - 6));
            const top = Math.max(6, Math.min(Number(y) || 0, window.innerHeight - h - 6));
            this.ctxMenu = {
                open: true,
                x: left,
                y: top,
                id: String(data.id),
                title: String(data.title || ''),
                isSystem: !!data.isSystem,
                /* v1.4.1.12：有子级才显示「聚焦节点 / 查看子级」 */
                hasChildren: this.hasChildren(data),
            };
            /*
             * v1.4.1.13：长按弹出后，用时间戳决定「要不要吃掉随后那一次 click」。
             * 以前用布尔标记 + 600ms 时间窗：布尔标记要等到一次 click 才复位，
             * 而安卓长按往往不补发 click，标记就一直挂着；遮罩上的 click 又常被
             * 时间窗挡掉，于是状态越积越乱，关掉一次菜单后再长按就弹不出来。
             * 现在只用时间戳（过期自动失效），并且关闭菜单统一走 onDocPointerDown，
             * 不再依赖手势尾巴上的 click / contextmenu。
             */
            this._swallowClickUntil = Date.now() + 800;
            this._ctxTouchY = null;
            document.addEventListener('scroll', this.onGlobalScrollClose, true);
        },
        /** 鼠标滚轮滚页面 = 关菜单 */
        onCtxMaskWheel() {
            this.closeCtxMenu();
        },
        onCtxMaskTouchStart(event) {
            const t = event?.touches && event.touches[0];
            this._ctxTouchY = t ? t.clientY : null;
        },
        /** 手指在遮罩上拖动超过 10px 视为滚动页面，收菜单 */
        onCtxMaskTouchMove(event) {
            const t = event?.touches && event.touches[0];
            if (!t) return;
            if (this._ctxTouchY == null) {
                this._ctxTouchY = t.clientY;
                return;
            }
            if (Math.abs(t.clientY - this._ctxTouchY) > 10) this.closeCtxMenu();
        },
        /** 页面（含任意内部滚动容器）一滚动就收菜单 */
        onGlobalScrollClose() {
            if (!this.ctxMenu.open) return;
            this.closeCtxMenu();
        },
        /**
         * v1.4.1.13（需求）：点击菜单之外关闭。
         * 用 document 捕获阶段的 pointerdown，而不是遮罩的 click ——
         * 长按手势尾巴上的 click / contextmenu 落在遮罩上时不会被误判成「点外面」；
         * 同时任何一次新的按下都能可靠关掉菜单，不需要 600ms 时间窗。
         */
        onDocPointerDown(event) {
            if (!this.ctxMenu.open) return;
            const t = event?.target;
            if (t && t.closest && t.closest('.mt-ctx')) return;
            this.closeCtxMenu();
        },
        closeCtxMenu() {
            this.clearLongPress();
            if (this.ctxMenu.open) this.ctxMenu = { ...this.ctxMenu, open: false };
            document.removeEventListener('scroll', this.onGlobalScrollClose, true);
            this._ctxTouchY = null;
        },
        /**
         * 长按（500ms）弹菜单。
         * v1.4.1.13：改用 pointer 事件 —— 每次按下都无条件重置计时器与坐标，
         * 不再依赖 touchstart / touchend 的配对，也就不会出现「关掉一次后再也弹不出来」。
         * 手指移动超过 8px 视为滚动 / 拖拽，取消长按；鼠标左键不参与（桌面端走右键）。
         */
        onNodePressStart(event, data) {
            this.clearLongPress();
            if (!data?.id) return;
            if (event && event.pointerType === 'mouse') return;
            /*
             * v1.4.1.16（需求：移动端「更多菜单」按钮点不开）
             * -------------------------------------------------------------------
             * 手指落在「更多菜单 / 展开子级」按钮上时，事件会冒泡到节点行，
             * 连带启动 500ms 长按计时器。手机上点这种 20×14 的小按钮，
             * 按下时长经常超过 500ms —— 于是弹出来的是「节点右键菜单」，
             * 更多菜单反而没开（随后那次 click 还被 _swallowClickUntil 吃掉）。
             * 这两个按钮有自己的交互，按下时不应参与节点长按。
             */
            const target = event && event.target;
            if (target && target.closest && target.closest('.mt-node-more, .mt-more-btn, .mt-node-act')) return;
            this._lpStartX = Number(event?.clientX) || 0;
            this._lpStartY = Number(event?.clientY) || 0;
            this._lpData = data;
            this._lpTimer = setTimeout(() => {
                this._lpTimer = null;
                const d = this._lpData;
                this._lpData = null;
                if (!d) return;
                this.showCtxAt(this._lpStartX, this._lpStartY, d);
            }, 500);
        },
        onNodePressMove(event) {
            if (!this._lpTimer) return;
            const dx = (Number(event?.clientX) || 0) - (this._lpStartX || 0);
            const dy = (Number(event?.clientY) || 0) - (this._lpStartY || 0);
            if (Math.sqrt(dx * dx + dy * dy) > 8) this.clearLongPress();
        },
        onNodePressEnd() {
            this.clearLongPress();
        },
        clearLongPress() {
            if (this._lpTimer) {
                clearTimeout(this._lpTimer);
                this._lpTimer = null;
            }
            this._lpData = null;
        },
        ctxAction(action) {
            const { id, title } = this.ctxMenu;
            const data = this.nodes.find((n) => String(n.id) === String(id)) || { id, title };
            this.closeCtxMenu();
            if (!id) return;
            if (action === 'open') return this.$emit('select', id);
            if (action === 'newtab') return this.openInNewTab(id);
            if (action === 'child') return this.$emit('create-child', { id, docType: data?.docType || '' });
            /* v1.4.1.12（需求）：右键 / 长按菜单补「聚焦节点」「查看子级」 */
            if (action === 'focus') return this.focusNode(data);
            if (action === 'view') return this.$emit('view-node', { id, title: data?.title || '' });
            if (action === 'rename') return this.doRename(data);
            if (action === 'delete') return this.doDelete(data);
        },
        /** 新标签页打开：路由按 base 解析，部署在子路径下也能用 */
        openInNewTab(id) {
            const href = this.$router.resolve({ path: '/memo', query: { id: String(id) } }).href;
            const win = window.open(href, '_blank');
            if (win) {
                try {
                    win.opener = null;
                } catch (e) {
                    /* 跨域 / 已被浏览器接管：忽略 */
                }
            } else {
                ElMessage.warning(this.$t('memo.newTabBlocked'));
            }
        },
        /** v1.4.1.1（需求）：聚焦节点 —— 只留该目录及其子级，作为唯一的一级目录 */
        focusNode(data) {
            if (!data || !data.id) return;
            this.focusId = String(data.id);
            this.focusTitle = String(data.title || '');
            this.applyExpandedKeys([this.focusId]);
            this.$emit('focus-node', { id: this.focusId, title: this.focusTitle });
        },
        clearFocus() {
            this.focusId = '';
            this.focusTitle = '';
            this.reload();
            this.$emit('focus-node', { id: '', title: '' });
        },
        allowDrag(node) {
            return !node.data.isSystem;
        },
        allowDrop(dragNode, dropNode, type) {
            if (!dragNode || !dropNode) return false;
            let p = dropNode;
            while (p) {
                if (p.data && p.data.id === dragNode.data.id) return false;
                p = p.parent;
            }
            if (dropNode.data.isSystem && type !== 'inner') return false;
            return true;
        },
        async onNodeDrop(dragNode, dropNode, type) {
            const dragId = dragNode?.data?.id;
            if (!dragId) return;
            const parentId = type === 'inner' ? dropNode.data.id : (dropNode.parent?.data?.id || '');
            try {
                if (String(dragNode.data.parentId || '') !== String(parentId || '') || type === 'inner') {
                    await moveNode(dragId, { parentId });
                }
                const container = type === 'inner' ? dropNode : dropNode.parent;
                const siblings = (container && container.childNodes ? container.childNodes : [])
                    .map((x) => x.data && x.data.id)
                    .filter(Boolean);
                if (siblings.length) await reorderNodes(parentId, siblings);
                await this.reload();
                this.$emit('changed', { docTypeChanged: true });
            } catch (e) {
                ElMessage.error(e?.message || this.$t('memo.saveFail'));
                await this.reload();
            }
        },
        onCommand(cmd, data) {
            if (cmd === 'edit') return this.$emit('select', data.id);
            if (cmd === 'focus') return this.focusNode(data);
            if (cmd === 'child') return this.$emit('create-child', { id: data.id, docType: data.docType });
            if (cmd === 'rename') return this.doRename(data);
            if (cmd === 'move') return this.openMove(data);
            if (cmd === 'promote') return this.doPromote(data);
            if (cmd === 'view') return this.$emit('view-node', { id: data.id, title: data.title || '' });
            /* v1.4.2（需求）：节点（含下级）整体更改实例 */
            if (cmd === 'changeInstance') {
                this.changeInstanceId = String(data.id);
                this.changeInstanceName = String(data.title || '');
                this.changeInstanceVisible = true;
                return;
            }
            if (cmd === 'delete') return this.doDelete(data);
        },
        /** v1.4.2（需求）：把节点连同子孙搬到另一个实例 —— 搬完树里就没有它了 */
        async doChangeInstance(toInstanceId) {
            const id = String(this.changeInstanceId || '');
            if (!id) return;
            try {
                await changeNoteInstance(id, toInstanceId, true);
                await this.reload();
                this.$emit('changed');
                ElMessage.success(this.$t('article.changeInstanceDone'));
            } catch (e) {
                ElMessage.error(e?.message || this.$t('memo.saveFail'));
            }
        },
        async doRename(node) {
            let value = '';
            try {
                const r = await ElMessageBox.prompt(this.$t('memo.renameTip'), this.$t('memo.rename'), {
                    inputValue: node.title || '',
                    confirmButtonText: this.$t('common.confirm'),
                    cancelButtonText: this.$t('common.cancel'),
                    inputValidator: (v) => (String(v || '').trim() ? true : this.$t('memo.nameRequired')),
                });
                value = String(r?.value || '').trim();
            } catch (e) {
                return;
            }
            if (!value || value === node.title) return;
            try {
                await renameNode(node.id, value);
                await this.reload();
                this.$emit('changed');
            } catch (e) {
                ElMessage.error(e?.message || this.$t('memo.saveFail'));
            }
        },
        /** 移动：弹窗选目标节点，确定后由后端重算文档类型 */
        openMove(node) {
            this.moveNode = node;
            this.moveTargetId = String(node.parentId || '');
            this.moveVisible = true;
        },
        async confirmMove() {
            if (!this.moveNode) return;
            if (this.moveTargetId === this.moveNode.id) {
                ElMessage.warning(this.$t('memo.moveSelfDenied'));
                return;
            }
            this.moveSaving = true;
            try {
                await moveNode(this.moveNode.id, { parentId: this.moveTargetId });
                this.moveVisible = false;
                await this.reload();
                this.$emit('changed', { docTypeChanged: true });
                ElMessage.success(this.$t('memo.moveDone'));
            } catch (e) {
                ElMessage.error(e?.message || this.$t('memo.saveFail'));
            } finally {
                this.moveSaving = false;
            }
        },
        /** 升级：层级上升一级（后端同步重算类型） */
        async doPromote(node) {
            try {
                await ElMessageBox.confirm(
                    this.$t('memo.promoteTip', { title: node.title || this.$t('memo.untitled') }),
                    this.$t('memo.promoteNode'),
                    {
                        type: 'warning',
                        confirmButtonText: this.$t('common.confirm'),
                        cancelButtonText: this.$t('common.cancel'),
                    },
                );
            } catch (e) {
                return;
            }
            try {
                await promoteNode(node.id);
                await this.reload();
                this.$emit('changed', { docTypeChanged: true });
                ElMessage.success(this.$t('memo.promoteDone'));
            } catch (e) {
                ElMessage.error(e?.message || this.$t('memo.saveFail'));
            }
        },
        async doDelete(node) {
            try {
                await ElMessageBox.confirm(
                    this.$t('memo.deleteNodeTip', { title: node.title || this.$t('memo.untitled') }),
                    this.$t('memo.deleteNode'),
                    {
                        type: 'warning',
                        confirmButtonText: this.$t('common.confirm'),
                        cancelButtonText: this.$t('common.cancel'),
                    },
                );
            } catch (e) {
                return;
            }
            try {
                await trashNote(node.id);
                await this.reload();
                this.$emit('changed', { removed: node.id });
            } catch (e) {
                ElMessage.error(e?.message || this.$t('memo.saveFail'));
            }
        },
        // ---------------- 节点设置 ----------------
        /** 下拉里「默认」项显示的图标：哨兵 / 空值都退回该类型的默认图标 */
        iconOfDraft(icon, fallback) {
            return !icon || icon === this.DEFAULT_PICK ? fallback : icon;
        },
        openNodeSettings() {
            const s = this.settings;
            const typeIcons = {};
            for (const d of DOC_TYPES) typeIcons[d.key] = (s.typeIcons && s.typeIcons[d.key]) || this.DEFAULT_PICK;
            this.settingsDraft = {
                rowHeight: s.rowHeight,
                /* v1.4.1.12：字号回填当前值（归一后一定有数） */
                fontSize: s.fontSize,
                showLines: s.showLines,
                /* v1.4.1.2（Bug 修复）：这一项之前漏在草稿之外，开关拨了也存不进去 */
                clickFolderExpand: !!s.clickFolderExpand,
                folderIcon: s.folderIcon || this.DEFAULT_PICK,
                typeIcons,
            };
            this.nodeSettingsVisible = true;
        },
        async saveNodeSettingsDlg() {
            this.nodeSettingsSaving = true;
            try {
                const d = this.settingsDraft;
                const typeIcons = {};
                for (const t of DOC_TYPES) {
                    const v = d.typeIcons[t.key];
                    typeIcons[t.key] = !v || v === this.DEFAULT_PICK ? '' : v;
                }
                const saved = await apiSaveNodeSettings({
                    rowHeight: d.rowHeight,
                    /* v1.4.1.12：节点字号随这一批设置一起提交 */
                    fontSize: d.fontSize,
                    showLines: d.showLines,
                    /* v1.4.1.2：点击目录节点是否展开子级，随这一批设置一起提交 */
                    clickFolderExpand: !!d.clickFolderExpand,
                    folderIcon: !d.folderIcon || d.folderIcon === this.DEFAULT_PICK ? '' : d.folderIcon,
                    typeIcons,
                });
                this.settings = normalizeNodeSettings(saved);
                this.$emit('node-settings-changed', this.settings);
                // 行高 / 关系线 / 图标变了，重建一次树让新设置完整生效
                this.defaultExpanded = this.openKeys.slice();
                this.treeKey += 1;
                this.nodeSettingsVisible = false;
                ElMessage.success(this.$t('memo.nodeSettingsSaved'));
            } catch (e) {
                ElMessage.error(e?.message || this.$t('memo.saveFail'));
            } finally {
                this.nodeSettingsSaving = false;
            }
        },
    },
};
</script>

<style scoped>
.mt-root {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    text-align: left;
}
.mt-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 10px 6px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
}
/* v1.4.1.1（需求）：聚焦态下顶部换成「退出聚焦」按钮 */
.mt-focus-exit {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 24px;
    padding: 0 9px;
    border: none;
    border-radius: 6px;
    background: var(--el-color-primary-light-9);
    color: var(--el-color-primary);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
}
.mt-focus-exit:hover {
    background: var(--el-color-primary-light-8);
}
.mt-title {
    font-weight: 600;
}
.mt-head-actions {
    display: inline-flex;
    align-items: center;
    gap: 5px;
}
.mt-add {
    width: 22px;
    height: 22px;
    border: none;
    border-radius: 5px;
    background: var(--el-fill-color);
    color: var(--el-text-color-regular);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
}
.mt-add:hover {
    background: var(--el-color-primary);
    color: #fff;
}
.mt-add-primary {
    background: var(--el-color-primary-light-9);
    color: var(--el-color-primary);
}
.mt-add-primary:hover {
    background: var(--el-color-primary);
    color: #fff;
}
.mt-search {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0 8px 6px;
    padding: 4px 8px;
    border-radius: 6px;
    background: var(--el-fill-color-light);
}
.mt-search-icon {
    font-size: 11px;
    color: var(--el-text-color-secondary);
}
.mt-search-input {
    flex: 1 1 auto;
    min-width: 0;
    border: none;
    outline: none;
    background: transparent;
    font-size: 12.5px;
    color: var(--el-text-color-primary);
}
.mt-search-clear {
    border: none;
    background: transparent;
    padding: 0;
    cursor: pointer;
    font-size: 10px;
    color: var(--el-text-color-secondary);
}
.mt-tree {
    flex: 1 1 auto;
    min-height: 0;
    overflow: auto;
    overscroll-behavior-y: contain;
    /* v1.3.9.1：滚动条出现 / 消失不再挤压行宽，避免滚动到边界时横向抖动 */
    scrollbar-gutter: stable;
    padding: 0 4px 12px;
}
/* 行高设置 */
.mt-tree :deep(.el-tree-node__content) {
    height: var(--mt-row-h, 32px);
}
/*
 * v1.3.9.1（需求）：层级缩进调小 + 关系线结构重做（保持虚线）。
 * 原生 indent 不再使用（:indent="0"），每层缩进改由容器 margin + 行首短虚线控制
 * （合计约 20px/层，比旧版 el-tree 默认的 16+24 小一半）；
 * 关系线 = 每个直接子节点左缘一条竖虚线（贯穿到该子树末尾，
 * 最后一个直接子节点只画到行中心），每行再从竖线接一段水平短虚线到行首 ——
 * 即参考图中的「直角折线」结构。
 */
.mt-tree :deep(.el-tree-node) {
    position: relative;
}
/* 行首展开箭头收紧：默认 padding 6px + 12px 字号把每行左缘撑出 24px 空白 */
.mt-tree :deep(.el-tree-node__expand-icon) {
    padding: 2px 3px;
    font-size: 11px;
    margin-right: 1px;
}
.mt-tree :deep(.el-tree-node__children) {
    margin-left: 8px;
    position: relative;
}
/* 竖虚线：挂在每个直接子节点上（el-tree-node 高度含其子树）
 * v1.3.9.2（需求）：去掉横向短线，只保留竖线，并把竖线摆到「父节点三角按钮的正下方」。
 * 子级容器比父行左移 8px，父行三角中心在父行左边缘 +8.5px，
 * 所以相对子级容器 left 取 0.5px 正好落在三角中心线上。 */
.mt-tree.show-lines :deep(.el-tree-node__children > .el-tree-node)::before {
    content: '';
    position: absolute;
    left: 0.5px;
    top: 0;
    height: 100%;
    border-left: 1px dashed var(--el-border-color);
    pointer-events: none;
}
/*
 * v1.4.1.1（需求）：最后一个子节点的竖线不再拖到整棵子树末尾，
 * 只画到本行文字的底部（行高减去行内的上下留白）。
 */
.mt-tree.show-lines :deep(.el-tree-node__children > .el-tree-node:last-child)::before {
    height: calc(var(--mt-row-h, 32px) - 8px);
}
/* 子级行左侧留出原「横向短线」占的 11px，去掉横线后层级缩进保持不变 */
.mt-tree :deep(.el-tree-node__children > .el-tree-node > .el-tree-node__content) {
    padding-left: 11px;
}
.mt-node {
    display: flex;
    align-items: center;
    gap: 4px;
    width: 100%;
    min-width: 0;
    padding-right: 2px;
    /* v1.4.1.12（需求）：节点名称字号可调（设置里默认 13px） */
    font-size: var(--mt-font-size, 13px);
    /* v1.4.1.12（需求）：长按要弹自己的菜单，别让系统去弹文字选择 / 放大镜 / 复制 */
    -webkit-touch-callout: none;
    -webkit-user-select: none;
    user-select: none;
}
.mt-node-main {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    flex: 0 1 auto;
    cursor: pointer;
}
.mt-node-icon {
    flex: 0 0 auto;
    font-size: 11px;
    color: var(--el-text-color-secondary);
}
.mt-node.is-system .mt-node-icon {
    color: var(--el-color-primary);
}
.mt-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.mt-node.is-current .mt-name {
    font-weight: 600;
}
.mt-count {
    flex: 0 0 auto;
    margin-left: 2px;
    font-size: 10.5px;
    color: var(--el-text-color-placeholder);
}
.mt-node-act {
    flex: 0 0 auto;
    margin-left: auto;
    border: none;
    background: transparent;
    cursor: pointer;
    padding: 1px 3px;
    font-size: 10px;
    color: var(--el-text-color-secondary);
    opacity: 0;
}
.mt-node:hover .mt-node-act,
.mt-node.is-current .mt-node-act {
    opacity: 1;
}
.mt-node-act:hover {
    color: var(--el-color-primary);
}
.mt-node-more {
    flex: 0 0 auto;
    margin-left: 2px;
    opacity: 0;
}
/*
 * v1.3.9.1（需求）：叶子节点的「更多菜单」也要像目录节点那样显示在行末（靠右对齐）。
 * 目录行靠 mt-node-act 的 auto margin 推到右侧；叶子行没有该按钮，由 is-leaf 补上。
 */
.mt-node-more.is-leaf {
    margin-left: auto;
}
.mt-node:hover .mt-node-more,
.mt-node.is-current .mt-node-more {
    opacity: 1;
}
.mt-more-btn {
    border: none;
    background: transparent;
    cursor: pointer;
    padding: 1px 3px;
    font-size: 11px;
    color: var(--el-text-color-secondary);
}
/* v1.3.9.1：顶部栏回收站按钮的激活态（从树底部移上来后保留高亮语义） */
.mt-add.is-trash-active {
    background: var(--el-color-primary);
    color: #fff;
}
/* 移动端：操作按钮常显（没有 hover） */
@media (hover: none) {
    .mt-node-more,
    .mt-node-act {
        opacity: 1;
    }
    /*
     * v1.4.1.16（需求）：手机上的「更多菜单」按钮只有 20×14，手指很难精准落点。
     * 用伪元素把可点区域向外扩 6px（不改布局、不撑行高），点偏一点也能命中。
     * v1.4.2（需求）：只向右 / 上下扩，左侧不再向左扩 ——
     * 左边紧挨着「展开 / 收起子级」按钮，向左扩出来的 6px 会盖住它，
     * 于是点「更多菜单」时连带触发了折叠。
     */
    .mt-more-btn {
        position: relative;
    }
    .mt-more-btn::before {
        content: '';
        position: absolute;
        left: 0;
        right: -6px;
        top: -7px;
        bottom: -7px;
    }
}
/*
 * v1.4.1.16（需求）：窄屏一律常显。
 * 平板 / 带触控板的二合一设备可能同时报 hover:hover，只靠 (hover:none) 会让
 * 按钮在手机宽度下仍然是透明的 —— 用户看到的是「这个按钮点不到 / 找不到」。
 */
@media (max-width: 900px) {
    .mt-node-more,
    .mt-node-act {
        opacity: 1;
    }
}

/* 节点设置弹窗 */
.mts-row {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 12px;
}
.mts-label {
    width: 128px;
    flex: 0 0 auto;
    font-size: 12.5px;
    color: var(--el-text-color-regular);
}
.mts-unit {
    font-size: 11px;
    color: var(--el-text-color-secondary);
}
.mts-section-title {
    margin: 16px 0 8px;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--el-text-color-primary);
    border-top: 1px solid var(--el-border-color-lighter);
    padding-top: 12px;
}
.mts-select {
    flex: 1 1 auto;
    min-width: 0;
}
.mts-opt {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
}
.mt-move-tip {
    margin: 0 0 10px;
    font-size: 12px;
    line-height: 1.6;
    color: var(--el-text-color-secondary);
}
.mt-move-select {
    width: 100%;
}

/* ============ v1.4.1.7：节点右键 / 长按菜单 ============ */
/*
 * v1.4.1.15（需求）：菜单层级必须在「节点树列表」之上。
 * 这两个数值原来分别是 2600 / 2601 —— v1.4.1.14 为了让移动端抽屉压住编辑器工具条，
 * 把抽屉提到了 6000，于是长按菜单反过来被抽屉盖住：菜单其实弹出来了，
 * 只是画在抽屉底下看不见，表现成「第二次长按不弹」。现在整体抬到 6100+。
 */
.mt-ctx-mask {
    position: fixed;
    inset: 0;
    z-index: 6100;
    background: transparent;
}
.mt-ctx {
    position: fixed;
    z-index: 6101;
    min-width: 168px;
    padding: 4px;
    border: 1px solid var(--el-border-color-light);
    border-radius: 8px;
    background: var(--el-bg-color-overlay);
    box-shadow: 0 8px 26px rgba(0, 0, 0, 0.18);
    text-align: left;
}
.mt-ctx-title {
    padding: 6px 10px 8px;
    margin-bottom: 2px;
    border-bottom: 1px solid var(--el-border-color-lighter);
    color: var(--el-text-color-secondary);
    font-size: 11.5px;
    line-height: 1.3;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}
.mt-ctx-item {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 7px 10px;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: var(--el-text-color-regular);
    font-size: 12.5px;
    text-align: left;
    cursor: pointer;
}
.mt-ctx-item:hover:not(:disabled) {
    background: var(--el-fill-color-light);
    color: var(--el-color-primary);
}
.mt-ctx-item:disabled {
    opacity: 0.45;
    cursor: not-allowed;
}
.mt-ctx-item.is-danger {
    color: var(--el-color-danger);
}
.mt-ctx-item.is-danger:hover:not(:disabled) {
    background: var(--el-color-danger-light-9);
    color: var(--el-color-danger);
}
.mt-ctx-item > svg {
    width: 12px;
    font-size: 12px;
}
</style>

<!--
    v1.4.1.15（需求）：节点「更多菜单」的层级也要在节点树列表之上。

    这里必须用**非 scoped** 样式：el-dropdown 的下拉是 teleport 到 body 的，
    scoped 生成的属性选择器落不到它身上。Element Plus 给弹层算的 z-index
    从 2000 起、每次打开自增，而移动端节点树抽屉是 6000 —— 弹层就被压在下面了。
    样式表里的 !important 能盖过 EP 写在元素上的行内 z-index。
-->
<style>
.mt-more-popper.el-popper {
    z-index: 6110 !important;
}
</style>
