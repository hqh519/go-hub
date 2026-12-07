<template>
    <!--
        文章分类树（v1.4.0）
        ----------------------------------------------------------------------------
        传统的文件夹结构：文章与待办各有一棵独立的树（后端按 type 分开）。

        结构对照记事页左栏（需求：可以直接复刻 /memo 的左栏）：
          · 顶部标题 + 「新建分类」+「全部收起 / 展开」；
          · 搜索框；
          · 固定两项「全部 / 未分类」——它们不是真实目录，用 __all / __unfiled 表示；
          · 树本身可拖拽换位、可拖进别的分类（同级排序与移动都走同一个接口）；
          · 底部「回收站」。
    -->
    <div class="aft-root">
        <div class="aft-head">
            <span class="aft-title">{{ type === 'todo' ? $t('article.todoTreeTitle') : $t('article.treeTitle') }}</span>
            <div class="aft-head-actions">
                <button
                    type="button"
                    class="aft-head-btn"
                    :title="allExpanded ? $t('memo.collapseAll') : $t('memo.expandAll')"
                    @click="toggleAll"
                >
                    <font-awesome-icon :icon="allExpanded ? 'angles-up' : 'angles-down'" />
                </button>
                <button type="button" class="aft-head-btn" :title="$t('article.newFolder')" @click="createRoot">
                    <font-awesome-icon icon="folder-plus" />
                </button>
                <!--
                    v1.4.1.15（需求）：待办的「回收站」从底部挪到「新建分类」后面，改成图标按钮。
                    文章那边保持原样（底部一条带文字的回收站），不受影响。
                -->
                <button
                    v-if="type === 'todo'"
                    type="button"
                    class="aft-head-btn"
                    :class="{ 'is-danger': active === '__trash' }"
                    :title="$t('memo.trash')"
                    @click="$emit('select', '__trash')"
                >
                    <font-awesome-icon icon="trash" />
                </button>
            </div>
        </div>

        <div class="aft-search">
            <font-awesome-icon icon="search" class="aft-search-icon" />
            <input
                v-model="search"
                class="aft-search-input"
                type="text"
                :placeholder="$t('article.searchFolder')"
                @input="applyFilter"
            />
            <button v-if="search" type="button" class="aft-search-clear" @click="clearSearch">
                <font-awesome-icon icon="times" />
            </button>
        </div>

        <div class="aft-fixed">
            <button
                type="button"
                class="aft-fixed-item"
                :class="{ 'is-active': active === '__all', 'is-drop-target': dropId === '__all' }"
                @click="$emit('select', '__all')"
                @dragover.prevent="onDragOver('__all', $event)"
                @dragleave="onDragLeave('__all')"
                @drop.prevent.stop="onDropTo('__all', $event)"
            >
                <font-awesome-icon :icon="type === 'todo' ? 'list-check' : 'file-lines'" class="aft-fixed-icon" />
                <span class="aft-fixed-name">{{ type === 'todo' ? $t('article.allTodos') : $t('article.allArticles') }}</span>
                <!-- v1.4.3（需求）：待办改成「完成数量/存在数量」 -->
                <span v-if="type === 'todo' && total" class="aft-count">{{ doneTotal }}/{{ total }}</span>
                <span v-else-if="total" class="aft-count">{{ total }}</span>
            </button>
            <button
                type="button"
                class="aft-fixed-item"
                :class="{ 'is-active': active === '__unfiled', 'is-drop-target': dropId === '__unfiled' }"
                @click="$emit('select', '__unfiled')"
                @dragover.prevent="onDragOver('__unfiled', $event)"
                @dragleave="onDragLeave('__unfiled')"
                @drop.prevent.stop="onDropTo('__unfiled', $event)"
            >
                <font-awesome-icon icon="folder-open" class="aft-fixed-icon" />
                <span class="aft-fixed-name">{{ $t('article.unfiled') }}</span>
                <span v-if="type === 'todo' && unfiled" class="aft-count">{{ unfiledDone }}/{{ unfiled }}</span>
                <span v-else-if="unfiled" class="aft-count">{{ unfiled }}</span>
            </button>
        </div>

        <div class="aft-tree">
            <el-tree
                ref="tree"
                :data="treeData"
                node-key="id"
                :indent="0"
                :props="{ label: 'name', children: 'children' }"
                :expand-on-click-node="false"
                :default-expanded-keys="expandedKeys"
                :current-node-key="active"
                :filter-node-method="filterNode"
                highlight-current
                draggable
                :allow-drop="allowDrop"
                :empty-text="$t('article.emptyFolder')"
                @node-click="onNodeClick"
                @node-drop="onNodeDrop"
            >
                <template #default="{ node, data }">
                    <div
                        class="aft-node"
                        :class="{ 'is-current': data.id === active, 'is-drop-target': dropId === String(data.id) }"
                        @dragover.prevent="onDragOver(String(data.id), $event)"
                        @dragleave="onDragLeave(String(data.id))"
                        @drop.prevent.stop="onDropTo(String(data.id), $event)"
                    >
                        <span class="aft-node-main" @click.stop="onNodeClick(data)">
                            <font-awesome-icon
                                :icon="node.expanded && hasChildren(data) ? 'folder-open' : 'folder'"
                                class="aft-node-icon"
                            />
                            <span class="aft-node-name" :title="data.name">{{ data.name }}</span>
                        </span>
                        <!-- v1.4.3（需求）：待办分类名后面显示「完成数量/存在数量」 -->
                        <span v-if="type === 'todo' && data.totalCount" class="aft-count">{{ data.doneCount || 0 }}/{{ data.totalCount }}</span>
                        <span v-else-if="data.totalCount" class="aft-count">{{ data.totalCount }}</span>
                        <el-dropdown
                            trigger="click"
                            class="aft-node-more"
                            @command="(cmd) => onCommand(cmd, data)"
                            @click.stop
                        >
                            <button type="button" class="aft-more-btn">
                                <font-awesome-icon icon="ellipsis-v" />
                            </button>
                            <template #dropdown>
                                <el-dropdown-menu>
                                    <!-- v1.4.1.16（需求）：待办分类的更多菜单里直接新建待办 -->
                                    <el-dropdown-item v-if="type === 'todo'" command="newTodo">
                                        <font-awesome-icon icon="plus" class="aft-menu-icon" />
                                        {{ $t('article.addTodoHere') }}
                                    </el-dropdown-item>
                                    <el-dropdown-item command="child" :divided="type === 'todo'">{{ $t('article.newSubFolder') }}</el-dropdown-item>
                                    <el-dropdown-item command="rename">{{ $t('article.renameFolder') }}</el-dropdown-item>
                                    <!-- v1.4.2（需求）：分类「更改实例」—— 连同子分类与其中的内容整体搬走 -->
                                    <el-dropdown-item command="changeInstance">{{ $t('article.changeInstance') }}</el-dropdown-item>
                                    <el-dropdown-item command="delete" divided>{{ $t('article.deleteFolder') }}</el-dropdown-item>
                                </el-dropdown-menu>
                            </template>
                        </el-dropdown>
                    </div>
                </template>
            </el-tree>
        </div>

        <!-- v1.4.1.15：待办的回收站已上移到标题行，这里只给文章保留 -->
        <div v-if="type !== 'todo'" class="aft-foot">
            <button
                type="button"
                class="aft-trash"
                :class="{ 'is-active': active === '__trash' }"
                @click="$emit('select', '__trash')"
            >
                <font-awesome-icon icon="trash" />
                <span>{{ $t('memo.trash') }}</span>
            </button>
        </div>
        <!-- v1.4.2（需求）：分类「更改实例」的接收实例面板（与其它页面同一个组件） -->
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
import { fetchFolders, createFolder, updateFolder, deleteFolder, reorderFolders, changeFolderInstance, updateArticle, articleError } from '@/utils/articleApi';

export default {
    name: 'ArticleFolderTree',
    components: { ChangeInstanceDialog },
    props: {
        /** article | todo —— 两套分类树互不相干 */
        type: { type: String, default: 'article' },
        /** 当前选中：'__all' / '__unfiled' / '__trash' / 分类 id */
        active: { type: String, default: '__all' },
        instanceId: { type: String, default: '' },
    },
    emits: ['select', 'loaded', 'changed'],
    data() {
        return {
            nodes: [],
            unfiled: 0,
            total: 0,
            /** v1.4.3：已完成数（分类名后显示「完成/存在」用） */
            unfiledDone: 0,
            doneTotal: 0,
            /** v1.4.3：拖动待办经过的分类（高亮提示「松手就放这儿」） */
            dropId: '',
            search: '',
            expandedKeys: [],
            allExpanded: false,
            /** v1.4.2：分类「更改实例」 */
            changeInstanceVisible: false,
            changeInstanceId: '',
            changeInstanceName: '',
        };
    },
    computed: {
        treeData() {
            const byParent = new Map();
            for (const n of this.nodes) {
                const p = n.parentId || '';
                if (!byParent.has(p)) byParent.set(p, []);
                byParent.get(p).push({ ...n, children: [] });
            }
            const build = (pid) => {
                const list = byParent.get(pid) || [];
                return list.map((n) => ({ ...n, children: build(n.id) }));
            };
            return build('');
        },
    },
    watch: {
        type() {
            this.reload();
        },
    },
    mounted() {
        this.reload();
    },
    methods: {
        hasChildren(data) {
            return Array.isArray(data.children) && data.children.length > 0;
        },
        async reload() {
            try {
                const r = await fetchFolders(this.type);
                this.nodes = Array.isArray(r?.nodes) ? r.nodes : [];
                this.unfiled = Number(r?.unfiled) || 0;
                this.total = Number(r?.total) || 0;
                this.unfiledDone = Number(r?.unfiledDone) || 0;
                this.doneTotal = Number(r?.doneTotal) || 0;
                this.$emit('loaded', { nodes: this.nodes, unfiled: this.unfiled, total: this.total });
            } catch (e) {
                this.nodes = [];
                ElMessage.error(articleError(e).message || this.$t('article.loadFail'));
            }
        },
        onNodeClick(data) {
            if (!data?.id) return;
            this.$emit('select', String(data.id));
        },
        applyFilter() {
            this.$refs.tree?.filter?.(this.search);
        },
        filterNode(value, data) {
            if (!value) return true;
            return String(data.name || '').toLowerCase().includes(String(value).toLowerCase());
        },
        clearSearch() {
            this.search = '';
            this.applyFilter();
        },
        toggleAll() {
            this.allExpanded = !this.allExpanded;
            if (this.allExpanded) {
                this.expandedKeys = this.nodes.map((n) => n.id);
                // el-tree 的 default-expanded-keys 只在初始化时生效，这里逐个展开
                this.$nextTick(() => {
                    const store = this.$refs.tree?.store;
                    if (store) this.nodes.forEach((n) => store.nodesMap?.[n.id] && (store.nodesMap[n.id].expanded = true));
                });
            } else {
                this.expandedKeys = [];
                this.$nextTick(() => {
                    const store = this.$refs.tree?.store;
                    if (store) this.nodes.forEach((n) => store.nodesMap?.[n.id] && (store.nodesMap[n.id].expanded = false));
                });
            }
        },
        async createRoot() {
            await this.promptCreate('');
        },
        async promptCreate(parentId) {
            let name = '';
            try {
                const r = await ElMessageBox.prompt(this.$t('article.folderNameTip'), this.$t('article.newFolder'), {
                    confirmButtonText: this.$t('common.confirm'),
                    cancelButtonText: this.$t('common.cancel'),
                    inputPlaceholder: this.$t('article.folderNamePlaceholder'),
                    inputValue: '',
                });
                name = String(r.value || '').trim();
            } catch (e) {
                return;
            }
            if (!name) return;
            try {
                const r = await createFolder({ type: this.type, name, parentId: parentId || '' });
                await this.reload();
                this.$emit('changed');
                if (r?.id) this.$emit('select', String(r.id));
                ElMessage.success(this.$t('article.folderCreated'));
            } catch (e) {
                ElMessage.error(articleError(e).message || this.$t('article.saveFail'));
            }
        },
        async onCommand(cmd, data) {
            /* v1.4.1.16（需求）：在该分类下直接新建待办，交给页面去建（页面才知道当前实例 / 列表刷新） */
            if (cmd === 'newTodo') return this.$emit('new-todo', String(data.id || ''));
            /* v1.4.2（需求）：更改实例 —— 先弹「选择接收实例」，选中后由 doChangeInstance 搬 */
            if (cmd === 'changeInstance') {
                this.changeInstanceId = String(data.id || '');
                this.changeInstanceName = String(data.name || '');
                this.changeInstanceVisible = true;
                return;
            }
            if (cmd === 'child') return this.promptCreate(data.id);
            if (cmd === 'rename') {
                let name = '';
                try {
                    const r = await ElMessageBox.prompt(this.$t('article.folderNameTip'), this.$t('article.renameFolder'), {
                        confirmButtonText: this.$t('common.confirm'),
                        cancelButtonText: this.$t('common.cancel'),
                        inputValue: data.name,
                    });
                    name = String(r.value || '').trim();
                } catch (e) {
                    return;
                }
                if (!name || name === data.name) return;
                try {
                    await updateFolder(data.id, { name, type: this.type });
                    await this.reload();
                    this.$emit('changed');
                } catch (e) {
                    ElMessage.error(articleError(e).message || this.$t('article.saveFail'));
                }
                return;
            }
            if (cmd === 'delete') {
                try {
                    await ElMessageBox.confirm(this.$t('article.deleteFolderTip', { name: data.name }), this.$t('article.deleteFolder'), {
                        type: 'warning',
                        confirmButtonText: this.$t('common.confirm'),
                        cancelButtonText: this.$t('common.cancel'),
                    });
                } catch (e) {
                    return;
                }
                try {
                    await deleteFolder(data.id, this.type);
                    if (this.active === data.id) this.$emit('select', '__all');
                    await this.reload();
                    this.$emit('changed');
                    ElMessage.success(this.$t('article.folderDeleted'));
                } catch (e) {
                    ElMessage.error(articleError(e).message || this.$t('article.saveFail'));
                }
            }
        },
        /**
         * v1.4.2（需求）：把分类（含子分类与其中内容）搬到另一个实例。
         * 搬完这棵树里就没有它了 —— 重载 + 通知宿主刷新列表。
         */
        async doChangeInstance(toInstanceId) {
            const id = String(this.changeInstanceId || '');
            if (!id) return;
            try {
                await changeFolderInstance(id, toInstanceId);
                if (this.active === id) this.$emit('select', '__all');
                await this.reload();
                this.$emit('changed');
                ElMessage.success(this.$t('article.changeInstanceDone'));
            } catch (e) {
                ElMessage.error(articleError(e).message || this.$t('article.saveFail'));
            }
        },
        /* ── v1.4.3：从待办列表拖一条过来，落到这个分类 ───────── */
        /**
         * 只有「列表行」拖过来才接：dataTransfer 里带 application/x-gohub-article，
         * 或者 window 上的兜底副本（dragover 阶段读不到 getData 的浏览器）。
         * 分类树自身的拖拽（换位 / 换父级）走 el-tree 那套 node-drop，不经过这里。
         */
        isArticleDrag(ev) {
            const dt = ev?.dataTransfer;
            if (dt && Array.isArray(dt.types) && dt.types.includes('application/x-gohub-article')) return true;
            return !!window.__gohubDragArticleId;
        },
        onDragOver(folderId, ev) {
            if (!this.isArticleDrag(ev)) return;
            try {
                ev.dataTransfer.dropEffect = 'move';
            } catch (e) {
                /* 忽略 */
            }
            this.dropId = String(folderId);
        },
        onDragLeave(folderId) {
            if (this.dropId === String(folderId)) this.dropId = '';
        },
        async onDropTo(folderId, ev) {
            this.dropId = '';
            if (!this.isArticleDrag(ev)) return;
            let id = '';
            try {
                id = String(ev.dataTransfer.getData('application/x-gohub-article') || '');
            } catch (e) {
                id = '';
            }
            if (!id) id = String(window.__gohubDragArticleId || '');
            window.__gohubDragArticleId = '';
            if (!id) return;
            const target = String(folderId || '');
            const folderIdValue = target === '__unfiled' || target === '__all' ? '' : target;
            try {
                await updateArticle(id, { folderId: folderIdValue });
                ElMessage.success(this.$t('article.movedToFolder'));
                await this.reload();
                this.$emit('changed');
            } catch (e) {
                ElMessage.error(articleError(e).message || this.$t('article.saveFail'));
            }
        },
        async onNodeDrop(dragging, drop, type) {            /*
             * 拖拽的两件事：
             *   · inner  → 移动进目标分类（改 parentId，排到末尾）；
             *   · before / after → 同级换位（改 sort）。
             * 服务端对「挂到自己子孙下」有防环校验，前端这里不做重复判断。
             */
            const dragId = String(dragging?.data?.id || '');
            const dropId = String(drop?.data?.id || '');
            if (!dragId || !dropId) return;
            try {
                if (type === 'inner') {
                    await updateFolder(dragId, { parentId: dropId, type: this.type });
                } else {
                    const parentId = String(drop?.data?.parentId || '');
                    const siblings = this.nodes
                        .filter((n) => String(n.parentId || '') === parentId && n.id !== dragId)
                        .map((n) => String(n.id));
                    const at = siblings.indexOf(dropId);
                    const ids = siblings.slice();
                    ids.splice(type === 'before' ? Math.max(0, at) : at + 1, 0, dragId);
                    await reorderFolders({ type: this.type, parentId, ids });
                }
                await this.reload();
                this.$emit('changed');
            } catch (e) {
                ElMessage.error(articleError(e).message || this.$t('article.saveFail'));
                await this.reload();
            }
        },
        allowDrop() {
            // 不做前端限制：防环由服务端判断，前端拦反而会让「拖回根级」变得不可能
            return true;
        },
    },
};
</script>

<style scoped>
.aft-root {
    display: flex;
    /* 全站后台有若干处 text-align: center 的继承，这里显式归左，避免列表文字居中 */
    text-align: left;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--el-bg-color);
}
.aft-head {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 12px 6px;
}
.aft-title {
    font-size: 13px;
    font-weight: 700;
    color: var(--el-text-color-primary);
    letter-spacing: 0.02em;
}
.aft-head-actions {
    margin-left: auto;
    display: flex;
    gap: 2px;
}
.aft-head-btn {
    width: 26px;
    height: 26px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--el-text-color-regular);
    font-size: 12px;
    cursor: pointer;
}
.aft-head-btn:hover {
    background: var(--el-fill-color);
    color: var(--el-color-primary);
}
.aft-search {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0 10px 6px;
    padding: 0 8px;
    height: 28px;
    border-radius: 8px;
    background: var(--el-fill-color-light);
}
.aft-search-icon {
    font-size: 11px;
    color: var(--el-text-color-placeholder);
}
.aft-search-input {
    flex: 1 1 auto;
    min-width: 0;
    border: none;
    outline: none;
    background: transparent;
    font-size: 12.5px;
    color: var(--el-text-color-primary);
}
.aft-search-clear {
    border: none;
    background: transparent;
    color: var(--el-text-color-placeholder);
    cursor: pointer;
    font-size: 11px;
}
.aft-fixed {
    flex: 0 0 auto;
    padding: 0 8px 4px;
    display: flex;
    flex-direction: column;
    gap: 1px;
}
.aft-fixed-item {
    display: flex;
    align-items: center;
    gap: 7px;
    width: 100%;
    height: 30px;
    padding: 0 8px;
    border: none;
    border-radius: 7px;
    background: transparent;
    color: var(--el-text-color-regular);
    font-size: 12.5px;
    text-align: left;
    cursor: pointer;
}
.aft-fixed-item:hover {
    background: var(--el-fill-color-light);
}
.aft-fixed-item.is-active {
    background: var(--el-color-primary-light-9);
    color: var(--el-color-primary);
    font-weight: 600;
}
.aft-fixed-icon {
    font-size: 12px;
    opacity: 0.8;
}
.aft-fixed-name {
    flex: 1 1 auto;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.aft-count {
    flex: 0 0 auto;
    font-size: 11px;
    color: var(--el-text-color-placeholder);
    font-variant-numeric: tabular-nums;
}
/* v1.4.3：拖动待办经过时的落点提示（与「当前分类」的选中态区分开：这里是虚线框） */
.aft-node.is-drop-target,
.aft-fixed-item.is-drop-target {
    background: var(--el-color-primary-light-9, rgba(64, 158, 255, 0.1));
    outline: 1px dashed var(--el-color-primary);
    outline-offset: -1px;
    border-radius: 7px;
}
.aft-tree {
    flex: 1 1 auto;
    min-height: 0;
    overflow: auto;
    padding: 0 6px 8px;
    overscroll-behavior: contain;
}
.aft-tree :deep(.el-tree) {
    background: transparent;
}
.aft-tree :deep(.el-tree-node__content) {
    height: 30px;
    border-radius: 7px;
}
.aft-tree :deep(.el-tree-node__content:hover) {
    background: var(--el-fill-color-light);
}
.aft-tree :deep(.el-tree-node.is-current > .el-tree-node__content) {
    background: var(--el-color-primary-light-9);
}
/* ============================================================
   v1.4.1.15（需求）：分类栏补上下层级关系线（参考 v1.3.8 笔记页左栏目录）。
   ------------------------------------------------------------------
   这套树原先写的是 :indent="0"，实测每一层都落在同一个 left（都在 6px），
   父子关系只能靠行首那个三角看出来 —— 层级一深就分不清谁是谁的子级。
   这里按记事页那套做法补两件事：
     · 子级容器右移 12px：正好让竖线落在父节点三角按钮的中心
       （树左右内边距 6px + 三角宽 24px / 2 = 18px）；
     · 每层再给 content 留 6px 内边距，这样每深一级整体右移 18px。
   竖虚线挂到每个直接子节点上（节点高度含其整棵子树），最后一个子节点
   只画到本行文字底部，不会多出一截悬空的线。
   ============================================================ */
.aft-tree :deep(.el-tree-node__children) {
    position: relative;
    margin-left: 12px;
}
.aft-tree :deep(.el-tree-node__children > .el-tree-node)::before {
    content: '';
    position: absolute;
    left: 0;
    top: 0;
    height: 100%;
    border-left: 1px dashed var(--el-border-color);
    pointer-events: none;
}
/* 最后一个子节点：线只画到本行（行高 30px，减 7px 让线尾收在文字基线附近） */
.aft-tree :deep(.el-tree-node__children > .el-tree-node:last-child)::before {
    height: calc(30px - 7px);
}
.aft-tree :deep(.el-tree-node__children > .el-tree-node > .el-tree-node__content) {
    padding-left: 6px;
}
.aft-node {
    display: flex;
    align-items: center;
    gap: 5px;
    width: 100%;
    min-width: 0;
    padding-right: 4px;
}
.aft-node-main {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    flex: 1 1 auto;
    padding-left: 4px;
}
.aft-node-icon {
    flex: 0 0 auto;
    font-size: 12.5px;
    color: var(--el-color-primary);
    opacity: 0.85;
}
.aft-node-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12.5px;
    color: var(--el-text-color-primary);
}
.aft-node.is-current .aft-node-name {
    color: var(--el-color-primary);
    font-weight: 600;
}
/* v1.4.1.16（需求）：分类菜单里的「添加待办」图标 */
.aft-menu-icon {
    margin-right: 6px;
    font-size: 11px;
}
.aft-more-btn {
    width: 22px;
    height: 22px;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: var(--el-text-color-placeholder);
    cursor: pointer;
    font-size: 11px;
    opacity: 0;
}
.aft-node:hover .aft-more-btn {
    opacity: 1;
}
.aft-more-btn:hover {
    background: var(--el-fill-color);
    color: var(--el-color-primary);
}
/* v1.4.1.16（需求）：触屏没有 hover，更多按钮必须常显，否则「添加待办」在手机上找不到入口 */
@media (hover: none) {
    .aft-more-btn {
        opacity: 1;
    }
}
/* 窄屏一律常显（二合一设备可能同时报 hover:hover） */
@media (max-width: 900px) {
    .aft-more-btn {
        opacity: 1;
    }
}
.aft-foot {
    flex: 0 0 auto;
    padding: 6px 10px 8px;
    border-top: 1px solid var(--el-border-color-lighter);
}
.aft-trash {
    display: flex;
    align-items: center;
    gap: 7px;
    width: 100%;
    height: 30px;
    padding: 0 8px;
    border: none;
    border-radius: 7px;
    background: transparent;
    color: var(--el-text-color-regular);
    font-size: 12.5px;
    cursor: pointer;
}
.aft-trash:hover {
    background: var(--el-fill-color-light);
    color: var(--el-color-danger);
}
.aft-trash.is-active {
    background: var(--el-color-danger-light-9);
    color: var(--el-color-danger);
    font-weight: 600;
}
</style>
