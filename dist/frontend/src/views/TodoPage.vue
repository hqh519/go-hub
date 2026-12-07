<template>
    <!--
        待办管理页（v1.4.0）—— /todo
        ----------------------------------------------------------------------------
        三栏：左分类目录 / 中待办列表 / 右编辑区（需求：参考记事页复刻左栏与中栏）。

        中栏按 joplin 的文章列表风格：标题前一个勾选框表示整篇完成，标题后一圈
        「正文待办项完成率」—— 完成率不是看那个勾，而是数正文里 `- [ ]` / `- [x]`
        各有几条，所以一篇待办可以「大项完成、子项还剩一半」。

        右侧编辑区与文章编辑页是**同一个组件**（ArticleEditPanel），
        模块一个不少：标题 / 摘要 / 封面 / 备注 / 正文 / 页签 / 标签 / 分类。

        移动端：目录进抽屉，列表与编辑两级切换（与记事页同一套处理）。
    -->
    <div
        class="tp-page"
        :class="{ 'is-mobile': isMobile, 'is-topbar-hidden': barsHidden, 'has-instance-badge': instanceSeq > 0 }"
        :style="instanceBadgeStyle"
    >
        <div class="tp-topbar">
            <DashboardTabs active-tab="todo">
                <!-- v1.4.2（需求）：页面切换下拉尾部加「切换实例」，与记事管理页完全一致 -->
                <template #extra-item="{ close }">
                    <div class="page-option-sep" aria-hidden="true"></div>
                    <button
                        type="button"
                        class="page-option admin-page-instance-option"
                        @click.stop="openInstanceFromPageSwitch(close)"
                    >
                        <span v-if="instanceSeq > 0" class="admin-page-instance-seq">{{ instanceSeq }}</span>
                        <font-awesome-icon v-else icon="server" class="admin-page-instance-icon" />
                        <span class="admin-page-instance-text">{{ $t('instancePicker.title') }}</span>
                    </button>
                </template>
            </DashboardTabs>
            <div class="tp-topbar-right">
                <button type="button" class="tp-publish-btn" @click="createTodo">
                    <font-awesome-icon icon="plus" class="tp-publish-icon" />
                    <span class="tp-publish-text">{{ $t('article.newTodo') }}</span>
                </button>
                <!--
                    v1.4.2（需求）：移动端的「返回列表」不只是回到列表栏 —— 改成跟记事管理页一样，
                    从左侧滑出待办列表栏（宽 92%、高 100%），图标换成「打开节点抽屉」那枚目录树图标。
                -->
                <button
                    v-if="isMobile && selectedId"
                    type="button"
                    class="tp-icon-btn tp-open-list-btn"
                    :title="$t('memo.openTree')"
                    @click="openListDrawer"
                >
                    <svg class="tp-open-list-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                        <path
                            d="M6.2 3.6v13.6a2.2 2.2 0 0 0 2.2 2.2h2.4"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="1.6"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                        />
                        <path d="M6.2 8.9h4.1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
                        <path
                            d="M11.1 6.6a1.1 1.1 0 0 1 1.1-1.1h2.2l1.2 1.3h4.9a1.1 1.1 0 0 1 1.1 1.1v2.6a1.1 1.1 0 0 1-1.1 1.1h-8.3a1.1 1.1 0 0 1-1.1-1.1z"
                            fill="currentColor"
                        />
                        <path
                            d="M11.1 15.4a1.1 1.1 0 0 1 1.1-1.1h2.2l1.2 1.3h4.9a1.1 1.1 0 0 1 1.1 1.1v2.6a1.1 1.1 0 0 1-1.1 1.1h-8.3a1.1 1.1 0 0 1-1.1-1.1z"
                            fill="currentColor"
                        />
                    </svg>
                </button>
                <!--
                    v1.4.1.15（需求）：删除（进回收站）从「编辑待办」栏挪到顶栏，
                    排在「刷新」左侧；没选中待办时不可点。
                -->
                <button
                    v-if="selectedId"
                    type="button"
                    class="tp-icon-btn is-danger"
                    :title="$t('article.delete')"
                    @click="deleteCurrent"
                >
                    <font-awesome-icon icon="trash" />
                </button>
                <button type="button" class="tp-icon-btn" :title="$t('article.refresh')" @click="reloadAll">
                    <font-awesome-icon icon="sync" />
                </button>
            </div>
        </div>

        <div class="tp-cols">
            <aside
                v-show="!isMobile || showTree"
                class="tp-col tp-col-tree"
                :class="{ 'is-drawer': isMobile && showTree }"
                :style="isMobile ? null : { flexBasis: `${treeWidth}px`, maxWidth: `${treeWidth}px` }"
            >
                <ArticleFolderTree
                    ref="tree"
                    type="todo"
                    :active="activeFolder"
                    :instance-id="instanceId"
                    @select="onPickFolder"
                    @loaded="onTreeLoaded"
                    @changed="onTreeChanged"
                    @new-todo="createTodoInFolder"
                />
                <span v-if="!isMobile" class="tp-resizer" :title="$t('memo.treeResize')" @pointerdown.prevent="startResize('tree', $event)"></span>
            </aside>

            <section
                v-show="!isMobile || !selectedId || listDrawer"
                class="tp-col tp-col-list"
                :class="{ 'is-drawer': isMobile && listDrawer }"
                :style="isMobile ? null : { flexBasis: `${listWidth}px`, maxWidth: `${listWidth}px` }"
            >
                <!--
                    v1.4.2（需求）：移动端的分类切换从「按钮 → 打开目录树」改成下拉框，
                    下拉里保持上下层级；后面跟一个「含子类」勾选框，
                    勾上后列表连子分类的待办一起加载。
                -->
                <div v-if="isMobile" class="tp-mobile-bar">
                    <button type="button" class="tp-mobile-btn is-icon" :title="$t('memo.openTree')" @click="openTreeDrawer">
                        <font-awesome-icon icon="folder-tree" />
                    </button>
                    <el-tree-select
                        v-model="activeFolder"
                        class="tp-mobile-folder"
                        size="small"
                        :data="folderOptions"
                        :props="{ value: 'value', label: 'label', children: 'children' }"
                        node-key="value"
                        check-strictly
                        default-expand-all
                        :render-after-expand="false"
                        popper-class="tp-folder-popper"
                        @visible-change="onFolderDropdownVisible"
                        @change="onMobileFolderChange"
                    />
                    <label class="tp-mobile-sub" :title="$t('article.includeSubTip')">
                        <el-checkbox v-model="includeSub" size="small" @change="onIncludeSubChange" />
                        <span>{{ $t('article.includeSub') }}</span>
                    </label>
                    <button
                        v-if="listDrawer"
                        type="button"
                        class="tp-mobile-btn is-icon tp-drawer-close"
                        :title="$t('common.close')"
                        @click="closeListDrawer"
                    >
                        <font-awesome-icon icon="times" />
                    </button>
                </div>
                <ArticleListPanel
                    ref="list"
                    v-model:deep="includeSub"
                    type="todo"
                    :folder-id="activeFolder"
                    :active-id="selectedId"
                    :instance-id="instanceId"
                    :folders="folders"
                    :compact="listWidth < 560"
                    @edit="openTodo"
                    @create="createTodo"
                    @changed="onListChanged"
                />
                <span v-if="!isMobile" class="tp-resizer" :title="$t('memo.treeResize')" @pointerdown.prevent="startResize('list', $event)"></span>
            </section>
            <!-- v1.4.2：抽屉遮罩（列表 / 目录树共用一套，点遮罩收起） -->
            <div v-if="isMobile && (showTree || listDrawer)" class="tp-drawer-mask" @click="closeDrawers"></div>

            <main class="tp-col tp-col-editor" v-show="!isMobile || !!selectedId">
                <ArticleEditPanel
                    ref="panel"
                    :article-id="selectedId"
                    type="todo"
                    embedded
                    :instance-id="instanceId"
                    :folders="folders"
                    :toolbar-config="editorConfig.toolbarLines || []"
                    :editor-config="editorConfig"
                    @close="backToList"
                    @changed="onEditorChanged"
                    @bars-hidden="barsHidden = $event"
                />
            </main>
        </div>

        <!-- v1.4.2：切换实例弹窗（与记事管理页 / 我的发布同一个组件） -->
        <InstanceSwitchDialog
            v-model="showInstanceDialog"
            :instance-id="instanceId"
            :instances="instances"
            @switch="switchInstanceTo"
            @manage="openInstanceManagement"
        />
    </div>
</template>

<script>
import { ElMessage } from 'element-plus';
import DashboardTabs from '@/components/DashboardTabs.vue';
import InstanceSwitchDialog from '@/components/InstanceSwitchDialog.vue';
import ArticleFolderTree from '@/components/article/ArticleFolderTree.vue';
import ArticleListPanel from '@/components/article/ArticleListPanel.vue';
import ArticleEditPanel from '@/components/article/ArticleEditPanel.vue';
import { createArticle, fetchFolders, setArticleInstance, articleError } from '@/utils/articleApi';
import { fetchEditorConfig } from '@/utils/articleEditorConfig';
import { ensureInstanceUnlocked, revokeInstanceUnlock } from '@/utils/instanceSwitch';
import axios from '@/utils/axios';

export default {
    name: 'TodoPage',
    components: { DashboardTabs, InstanceSwitchDialog, ArticleFolderTree, ArticleListPanel, ArticleEditPanel },
    data() {
        return {
            isMobile: false,
            instance: '',
            instances: [],
            activeFolder: '__all',
            folders: [],
            selectedId: '',
            showTree: false,
            /** v1.4.2：移动端编辑态从左侧滑出的待办列表抽屉 */
            listDrawer: false,
            /** v1.4.2：列表是否连子分类一起加载 */
            includeSub: false,
            treeWidth: 200,
            listWidth: 360,
            editorConfig: { toolbarLines: [] },
            /** v1.4.1：移动端滚动时收起顶栏（由编辑面板的滚动判定驱动） */
            barsHidden: false,
            /** v1.4.2：切换实例弹窗（与记事管理页同一个组件） */
            showInstanceDialog: false,
        };
    },
    computed: {
        instanceId() {
            return this.instance || '';
        },
        instanceSeq() {
            const cur = String(this.instanceId || '');
            if (!cur) return 0;
            const idx = this.instances.findIndex((i) => String(i.id) === cur);
            return idx >= 0 ? idx + 1 : 0;
        },
        instanceBadgeStyle() {
            const n = this.instanceSeq;
            if (!n) return null;
            const circled = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪', '⑫', '⑬', '⑭', '⑮', '⑯', '⑰', '⑱', '⑲', '⑳'];
            const text = n <= circled.length ? circled[n - 1] : `(${n})`;
            return { '--instance-seq': `"${text}"` };
        },
        currentFolderName() {
            if (this.activeFolder === '__all') return this.$t('article.allTodos');
            if (this.activeFolder === '__unfiled') return this.$t('article.unfiled');
            if (this.activeFolder === '__trash') return this.$t('memo.trash');
            return this.folders.find((f) => f.id === this.activeFolder)?.name || this.$t('article.allTodos');
        },
        /**
         * v1.4.2（需求）：移动端分类下拉的数据源。
         * 结构按 parentId 还原成树，保留「全部 / 未分类」两项固定入口，回收站放最后。
         */
        folderOptions() {
            const byParent = new Map();
            for (const f of this.folders) {
                const p = String(f.parentId || '');
                if (!byParent.has(p)) byParent.set(p, []);
                byParent.get(p).push(f);
            }
            const build = (pid) =>
                (byParent.get(pid) || []).map((f) => {
                    const children = build(String(f.id));
                    return {
                        value: String(f.id),
                        label: String(f.name || ''),
                        children: children.length ? children : undefined,
                    };
                });
            return [
                { value: '__all', label: this.$t('article.allTodos') },
                { value: '__unfiled', label: this.$t('article.unfiled') },
                ...build(''),
                { value: '__trash', label: this.$t('memo.trash') },
            ];
        },
    },
    async mounted() {
        this.syncViewport();
        window.addEventListener('resize', this.syncViewport);
        try {
            this.instance = localStorage.getItem('gohub_instance_id') || '';
        } catch (e) {
            this.instance = '';
        }
        ensureInstanceUnlocked(this.instance).catch(() => {});
        setArticleInstance(this.instance);
        this.restoreWidths();
        this.fetchInstances();
        // v1.4.2.1（需求）：分类下拉要能独立加载，不再依赖左侧目录树先渲染一次
        this.loadFolders();
        this.editorConfig = await fetchEditorConfig(this.instance);
        const id = String(this.$route?.query?.id || '');
        if (id) this.openTodo(id);
        this.$nextTick(this.measureTopbarHeight);
    },
    updated() {
        this.measureTopbarHeight();
    },
    beforeUnmount() {
        window.removeEventListener('resize', this.syncViewport);
        // 离开页面（切路由）也要把编辑中的内容写掉
        this.$refs.panel?.flushNow?.();
    },
    methods: {
        syncViewport() {
            this.isMobile = window.innerWidth <= 900;
            /*
             * v1.4.1.15（需求）：滚动收起顶栏对全部终端生效，
             * 切到桌面端不再强制把顶栏放出来（原来这里会把它重置为显示）。
             */
        },
        /** v1.4.1：量顶栏真实高度写进 --tp-tb-h */
        measureTopbarHeight() {
            const bar = this.$el && this.$el.querySelector ? this.$el.querySelector('.tp-topbar') : null;
            if (!bar) return;
            const h = bar.offsetHeight;
            if (h > 0 && this._tpBarH !== h) {
                this._tpBarH = h;
                this.$el.style.setProperty('--tp-tb-h', `${h}px`);
            }
        },
        onTreeLoaded({ nodes }) {
            this.folders = Array.isArray(nodes) ? nodes : [];
        },
        onPickFolder(id) {
            this.activeFolder = String(id || '__all');
            if (this.isMobile) {
                this.showTree = false;
                /*
                 * v1.4.2.1（需求）：在「目录」抽屉里点了分类之后，不要直接回编辑页 ——
                 * 先切回待办列表抽屉，让用户看到这个分类下有哪些待办，
                 * 再点某一条才进编辑页（与桌面端「左栏点分类 → 中栏看列表」一致）。
                 * 列表页自己（没有正在编辑的待办）不需要再套一层抽屉。
                 */
                this.listDrawer = !!this.selectedId;
            }
            // 回收站里选中一篇没有意义（列表只给恢复 / 彻底删除），顺手退出编辑态
            if (this.activeFolder === '__trash') this.selectedId = '';
        },
        /* ── v1.4.2：移动端抽屉（待办列表 / 分类目录） ───────────────── */
        openListDrawer() {
            this.showTree = false;
            this.listDrawer = true;
        },
        closeListDrawer() {
            this.listDrawer = false;
        },
        openTreeDrawer() {
            this.listDrawer = false;
            this.showTree = true;
        },
        closeDrawers() {
            this.showTree = false;
            this.listDrawer = false;
        },
        /**
         * v1.4.2.1（需求）：移动端分类下拉点开时要能直接看到分类。
         * 之前分类数据只由左侧目录树 emit 上来，没打开过抽屉时下拉是空的；
         * 这里补一次主动拉取，与树用同一个接口、同一份结构。
         */
        async loadFolders() {
            try {
                const r = await fetchFolders('todo');
                this.folders = Array.isArray(r?.nodes) ? r.nodes : [];
            } catch (e) {
                /* 拉不到就等目录树那边补 */
            }
        },
        onFolderDropdownVisible(visible) {
            if (visible && !this.folders.length) this.loadFolders();
        },
        /** 移动端分类下拉：选中即切（列表会因 folderId 变化自动重载） */
        onMobileFolderChange(v) {
            const id = String(v || '__all');
            this.activeFolder = id;
            if (id === '__trash') this.selectedId = '';
            /*
             * v1.4.2.1（需求）：在编辑页通过下拉换分类，同样先回列表抽屉 ——
             * 换分类的意图是「看看这个分类下有什么」，不是继续编辑上一篇。
             */
            if (this.isMobile) this.listDrawer = !!this.selectedId;
        },
        onIncludeSubChange() {
            // deep 由 ArticleListPanel 监听，勾选变化后它会自己重载
        },
        onTreeChanged() {
            this.$refs.list?.reload?.();
        },
        onListChanged() {
            this.$refs.tree?.reload?.();
        },
        onEditorChanged() {
            // 列表里的完成率 / 标题随保存刷新（只刷列表，不动编辑器）
            this.$refs.list?.reload?.();
            this.$refs.tree?.reload?.();
        },
        openTodo(id) {
            if (!id) return;
            // 切到另一篇之前，先把当前这篇没落库的改动写掉
            this.$refs.panel?.flushNow?.();
            this.selectedId = String(id);
            // 从抽屉里选了一篇：收起抽屉，露出编辑器
            if (this.isMobile) {
                this.listDrawer = false;
                this.showTree = false;
            }
            if (this.$route?.query?.id !== id) {
                this.$router.replace({ path: '/todo', query: { ...this.$route.query, id } }).catch(() => {});
            }
        },
        backToList() {
            // 回列表前把这一篇没落库的改动写掉（自动保存有 0.8~1.5s 空窗）
            this.$refs.panel?.flushNow?.();
            this.selectedId = '';
            this.listDrawer = false;
            // 回到列表：顶栏必须露出来，否则用户看不到页面切换 / 新建
            this.barsHidden = false;
            if (this.$route?.query?.id) {
                const q = { ...this.$route.query };
                delete q.id;
                this.$router.replace({ path: '/todo', query: q }).catch(() => {});
            }
        },
        reloadAll() {
            this.$refs.tree?.reload?.();
            this.$refs.list?.reload?.();
        },
        /**
         * v1.4.1.15（需求）：顶栏的删除按钮（原「编辑待办」栏右侧那个）。
         * 真正的删除逻辑（确认弹窗 / 调接口 / 提示）仍在 ArticleEditPanel.remove()，
         * 这里只负责转发 —— 避免同一套逻辑写两遍，删完的关闭与刷新也由它一并处理。
         */
        deleteCurrent() {
            if (!this.selectedId) return;
            this.$refs.panel?.remove?.();
        },
        async createTodo() {
            const folderId = this.activeFolder.startsWith('__') ? '' : this.activeFolder;
            try {
                /*
                 * v1.4.1（需求）：
                 *  · 标题自动填「待办 YYYY-MM-DD」
                 *  · 待办没有草稿态，新建即发布（后端对 type=todo 的默认值也是 published）
                 */
                const d = new Date();
                const p2 = (n) => String(n).padStart(2, '0');
                const title = `待办 ${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
                const r = await createArticle({ type: 'todo', folderId, title, status: 'published' });
                if (!r?.id) throw new Error(this.$t('article.saveFail'));
                this.openTodo(r.id);
                this.$refs.list?.reload?.();
                this.$refs.tree?.reload?.();
            } catch (e) {
                ElMessage.error(articleError(e).message || this.$t('article.saveFail'));
            }
        },
        /* v1.4.1.16（需求）：分类「更多菜单 → 添加待办」——
           先把当前分类切到该分类，再走同一个 createTodo（标题 / 状态 / 列表刷新全部复用） */
        async createTodoInFolder(folderId) {
            const id = String(folderId || '');
            if (!id) return this.createTodo();
            this.activeFolder = id;
            if (this.isMobile) this.showTree = false;
            await this.$nextTick();
            await this.$refs.list?.reload?.();
            return this.createTodo();
        },
        /* 两处拖拽宽度（树栏 / 列表栏），与记事页同一套记忆方式 */
        restoreWidths() {
            const t = Number(localStorage.getItem('gohub_todo_tree_w') || 0);
            if (t >= 150 && t <= 360) this.treeWidth = t;
            const l = Number(localStorage.getItem('gohub_todo_list_w') || 0);
            if (l >= 240 && l <= 560) this.listWidth = l;
        },
        startResize(which, ev) {
            const isTree = which === 'tree';
            const startX = ev?.clientX ?? 0;
            const base = isTree ? this.treeWidth : this.listWidth;
            const min = isTree ? 150 : 240;
            const max = isTree ? 360 : 560;
            const move = (e) => {
                const w = Math.min(max, Math.max(min, base + (e.clientX - startX)));
                if (isTree) this.treeWidth = w;
                else this.listWidth = w;
            };
            const up = () => {
                window.removeEventListener('pointermove', move);
                window.removeEventListener('pointerup', up);
                try {
                    localStorage.setItem(isTree ? 'gohub_todo_tree_w' : 'gohub_todo_list_w', String(isTree ? this.treeWidth : this.listWidth));
                } catch (e) {
                    /* 忽略 */
                }
            };
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up);
        },
        async fetchInstances() {
            try {
                const res = await axios.get('/api/instances');
                const list = Array.isArray(res.data) ? res.data : [];
                this.instances = [...list].sort((a, b) => (new Date(a.createdAt).getTime() || 0) - (new Date(b.createdAt).getTime() || 0));
            } catch (e) {
                this.instances = [];
            }
        },
        /* ── v1.4.2：切换实例（复刻记事管理页 / 我的发布） ───────────────── */
        openInstanceFromPageSwitch(closeFn) {
            this.showInstanceDialog = true;
            if (typeof closeFn === 'function') closeFn();
        },
        async switchInstanceTo(id) {
            const next = id == null ? '' : String(id);
            if (next === this.instanceId) {
                this.showInstanceDialog = false;
                return;
            }
            const ok = await ensureInstanceUnlocked(next);
            if (!ok) return;
            await revokeInstanceUnlock(this.instanceId);
            try {
                localStorage.setItem('gohub_instance_id', next);
            } catch (e) {
                /* 隐私模式忽略 */
            }
            this.instance = next;
            this.showInstanceDialog = false;
            this.$message.success(this.$t('instancePicker.switchSuccess'));
            setTimeout(() => window.location.reload(), 600);
        },
        async openInstanceManagement() {
            const win = window.open('about:blank', '_blank');
            let url = '/customerConfig';
            try {
                const res = await axios.get('/api/manage/users');
                const list = Array.isArray(res.data) ? res.data : [];
                const me = this.$store?.getters?.sessionUser || '';
                const hit = me ? list.find((u) => u && u.username === me) : null;
                if (hit && hit.id !== undefined && hit.id !== null && hit.id !== '') {
                    url = `/customerConfig/edit/${encodeURIComponent(hit.id)}?anchor=instances`;
                }
            } catch (e) {
                /* 取不到就退回用户管理列表 */
            }
            if (win) win.location.href = url;
            else window.open(url, '_blank');
        },
    },
};
</script>

<style scoped>
.tp-page {
    display: flex;
    /* 全站后台有若干处 text-align: center 的继承，这里显式归左，避免列表文字居中 */
    text-align: left;
    flex-direction: column;
    height: 100vh;
    height: 100dvh;
    background: var(--el-bg-color-page);
    overflow: hidden;
    overscroll-behavior: none;
}
.tp-topbar {
    flex: 0 0 auto;
    position: relative;
    z-index: 60;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 14px;
    background: var(--el-bg-color);
    border-bottom: 1px solid var(--el-border-color-lighter);
    /* v1.4.1（需求）：移动端上滚收起顶栏，高度按 JS 量的 --tp-tb-h 精确上移 */
    transition: margin-top 0.18s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.14s linear;
}
.tp-page.is-topbar-hidden .tp-topbar {
    margin-top: calc(-1 * var(--tp-tb-h, 49px) - 1px);
    opacity: 0;
    pointer-events: none;
}
/* ── v1.4.2.1（需求）：页面切换下拉里的「切换实例」条目，逐字复刻记事管理页 ── */
.tp-page :deep(.page-option-sep) {
    flex: 0 0 auto;
    height: 1px;
    margin: 6px 4px;
    background: var(--el-border-color-lighter);
    opacity: 0.9;
}
.tp-page :deep(.admin-page-instance-option) {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    width: 100%;
    box-sizing: border-box;
    height: var(--page-option-height, 37px);
    padding: 0 12px;
    border: none;
    border-radius: 10px;
    background: transparent;
    color: var(--el-text-color-primary);
    font-family: inherit;
    font-size: var(--page-option-font-size, 15px);
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
}
.tp-page :deep(.admin-page-instance-option:hover) {
    color: var(--el-color-primary);
}
.tp-page :deep(.admin-page-instance-seq) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 16px;
    height: 16px;
    padding: 0 4px;
    box-sizing: border-box;
    border-radius: 999px;
    background: var(--el-color-primary);
    color: #fff;
    font-size: 11px;
    font-weight: 600;
    line-height: 16px;
}
.tp-page :deep(.admin-page-instance-icon) {
    font-size: 13px;
    opacity: 0.75;
}
.tp-topbar-right {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 5px;
}
.tp-publish-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 13px;
    border: none;
    border-radius: 9px;
    background: var(--el-color-primary);
    color: #fff;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
}
.tp-publish-btn:hover {
    filter: brightness(1.06);
}
.tp-icon-btn {
    width: 30px;
    height: 30px;
    border: none;
    border-radius: 7px;
    background: transparent;
    color: var(--el-text-color-regular);
    cursor: pointer;
    font-size: 13px;
}
.tp-icon-btn:hover {
    background: var(--el-fill-color);
    color: var(--el-color-primary);
}
.tp-cols {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    gap: 1px;
    background: var(--el-border-color-lighter);
}
.tp-col {
    position: relative;
    background: var(--el-bg-color);
    min-height: 0;
    overflow: hidden;
    display: flex;
    flex-direction: column;
}
.tp-col-tree {
    flex: 0 0 auto;
}
.tp-col-list {
    flex: 0 0 auto;
    min-width: 0;
}
.tp-col-editor {
    flex: 1 1 auto;
    min-width: 0;
}
.tp-resizer {
    position: absolute;
    top: 0;
    right: -3px;
    width: 6px;
    height: 100%;
    cursor: col-resize;
    z-index: 5;
}
.tp-mobile-bar {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    border-bottom: 1px solid var(--el-border-color-lighter);
}
.tp-mobile-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 10px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 8px;
    background: var(--el-bg-color);
    color: var(--el-text-color-regular);
    font-size: 12.5px;
    cursor: pointer;
}
/* v1.4.2：移动端只有图标的按钮 / 分类下拉 / 含子类勾选框 */
.tp-mobile-btn.is-icon {
    flex: 0 0 auto;
    width: 30px;
    padding: 0;
    justify-content: center;
}
.tp-mobile-folder {
    flex: 1 1 auto;
    min-width: 0;
}
.tp-mobile-sub {
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    color: var(--el-text-color-regular);
    white-space: nowrap;
}
.tp-drawer-close {
    flex: 0 0 auto;
}

/* v1.4.2：移动端抽屉（复刻记事管理页：左侧滑出、宽 92%、高 100%、层级在编辑器浮层之上） */
.tp-col-list.is-drawer,
.tp-col-tree.is-drawer {
    position: fixed;
    left: 0;
    top: 0;
    bottom: 0;
    z-index: 6000;
    width: 92%;
    max-width: 92%;
    height: 100%;
    background: var(--el-bg-color);
    box-shadow: 0 0 26px rgba(0, 0, 0, 0.38);
    animation: tp-drawer-in 0.22s ease-out;
}
@keyframes tp-drawer-in {
    from {
        transform: translateX(-100%);
    }
    to {
        transform: translateX(0);
    }
}
.tp-drawer-mask {
    position: fixed;
    inset: 0;
    z-index: 5990;
    background: rgba(0, 0, 0, 0.42);
    animation: tp-mask-in 0.22s ease-out;
}
@keyframes tp-mask-in {
    from {
        opacity: 0;
    }
    to {
        opacity: 1;
    }
}
/* 顶栏那枚「打开列表抽屉」图标（与记事管理页同一尺寸） */
.tp-open-list-icon {
    width: 15px;
    height: 15px;
    display: block;
}
.tp-open-list-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
}

@media (max-width: 900px) {
    .tp-publish-text {
        display: none;
    }
    .tp-publish-btn {
        width: 32px;
        padding: 0;
        justify-content: center;
    }
    .tp-col-tree,
    .tp-col-list,
    .tp-col-editor {
        flex: 1 1 100% !important;
        max-width: none !important;
    }
}

/*
 * v1.4.2-2（需求）：左上角「页面切换」按钮上显示当前实例序号。
 * 数据与 :style 早就备好了（instanceSeq / instanceBadgeStyle / has-instance-badge），
 * 缺的是这段 ::after —— 之前类名和变量都在，画不出来，看着就是「没生效」。
 * 与 MemoPage 逐字同款：桌面端跟在页名后面，移动端按钮太窄则浮在图标左上角。
 */
.tp-page.has-instance-badge :deep(.page-option.is-current .page-switcher-title::after) {
    content: var(--instance-seq, "");
    margin-left: 4px;
    font-size: 0.72em;
    font-weight: 700;
    line-height: 1;
    color: var(--tabs-switcher-accent-color, var(--el-color-primary));
    vertical-align: 1px;
}

@media (max-width: 768px) {
    .tp-page.has-instance-badge :deep(.page-option.is-current) {
        position: relative;
    }

    .tp-page.has-instance-badge :deep(.page-option.is-current .page-switcher-title::after) {
        content: none;
    }

    .tp-page.has-instance-badge :deep(.page-option.is-current::after) {
        content: var(--instance-seq, "");
        position: absolute;
        z-index: 2;
        top: -2px;
        left: 6px;
        min-width: 14px;
        padding: 0 3px;
        border-radius: 999px;
        background: var(--el-color-primary);
        color: #fff;
        font-size: 9px;
        font-weight: 700;
        line-height: 14px;
        text-align: center;
    }
}
</style>
