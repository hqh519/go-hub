<template>
    <!--
        文章 / 待办列表（v1.4.0）
        ----------------------------------------------------------------------------
        右栏「博客列表式」文章管理（需求：参考博客后台的文章列表，不直接复刻）。

        一条记录 = 封面缩略 + 标题 + 两行摘要 + 分类 / 作者 / 浏览 / 评论 / 日期 / 字数，
        右侧是操作区（编辑 + 更多菜单）。待办变体在前面多一个整篇勾选框，
        后面多一圈「正文待办项完成率」，其余完全一致 —— 两者本就是同一张表。
    -->
    <div class="alp-root" :class="{ 'is-compact': compact, 'is-todo': type === 'todo', 'is-article': type === 'article' }">
        <div v-if="!hideToolbar" class="alp-toolbar">
            <!--
                v1.4.3（需求）：待办的工具条改成图标化 ——
                  [含子级勾选框] [搜索图标 → 点开才展开输入框] [排序图标 → 下拉排序页] [刷新]
                文章那边保持原来的「搜索框 + 状态 + 排序」不变（本次需求只提待办）。
            -->
            <template v-if="type === 'todo'">
                <label class="alp-sub" :title="$t('article.includeSubTip')">
                    <el-checkbox v-model="deepModel" size="small" />
                    <span class="alp-sub-text">{{ $t('article.includeSub') }}</span>
                </label>
                <div class="alp-search" :class="{ 'is-open': searchOpen }">
                    <button
                        type="button"
                        class="alp-search-toggle"
                        :class="{ 'is-active': searchOpen || !!search }"
                        :title="$t('article.searchTodo')"
                        :aria-label="$t('article.searchTodo')"
                        @click="toggleSearch"
                    >
                        <font-awesome-icon icon="search" />
                    </button>
                    <input
                        v-if="searchOpen"
                        ref="searchInput"
                        v-model="search"
                        class="alp-search-input"
                        type="text"
                        :placeholder="$t('article.searchTodo')"
                        @keyup.enter="reload"
                        @keyup.esc="closeSearch"
                    />
                    <button v-if="searchOpen && search" type="button" class="alp-search-clear" @click="clearSearch">
                        <font-awesome-icon icon="times" />
                    </button>
                </div>
                <!--
                    排序：直接复刻图床管理页那套「升 / 降序 + 字段带勾选」的下拉页。
                    v1.4.3（需求「点击或鼠标放上去时展开」）：桌面端叠加悬停展开 / 移走收起，
                    与图床管理页的排序下拉同一套做法（触屏只走点击）。
                -->
                <div class="alp-sort-wrap" @mouseenter="onSortHoverEnter" @mouseleave="onSortHoverLeave">
                <el-dropdown ref="sortDropdown" class="alp-sort-drop" trigger="click" placement="bottom-end" @command="onSortField">
                    <button type="button" class="alp-icon-btn" :title="$t('article.sortBy')">
                        <font-awesome-icon :icon="order === 'asc' ? 'sort-amount-up' : 'sort-amount-down'" />
                    </button>
                    <template #dropdown>
                        <el-dropdown-menu class="alp-sort-menu">
                            <div v-if="sort !== 'default'" class="alp-sort-order">
                                <el-radio-group v-model="order" size="small" @change="applySortOrder">
                                    <el-radio-button label="asc">{{ $t('dashboard.sortAsc') }}</el-radio-button>
                                    <el-radio-button label="desc">{{ $t('dashboard.sortDesc') }}</el-radio-button>
                                </el-radio-group>
                            </div>
                            <el-divider v-if="sort !== 'default'" class="alp-sort-divider" />
                            <el-dropdown-item
                                v-for="o in todoSortOptions"
                                :key="o.value"
                                :command="o.value"
                                :class="{ 'is-selected': sort === o.value }"
                            >
                                <span>{{ $t(o.label) }}</span>
                                <font-awesome-icon v-if="sort === o.value" icon="check" class="alp-sort-check" />
                            </el-dropdown-item>
                        </el-dropdown-menu>
                    </template>
                </el-dropdown>
                </div>
                <button type="button" class="alp-icon-btn" :title="$t('memo.reload')" @click="reload">
                    <font-awesome-icon icon="sync" />
                </button>
            </template>
            <template v-else>
                <div class="alp-search">
                    <font-awesome-icon icon="search" class="alp-search-icon" />
                    <input
                        v-model="search"
                        class="alp-search-input"
                        type="text"
                        :placeholder="$t('article.searchArticle')"
                        @keyup.enter="reload"
                    />
                    <button v-if="search" type="button" class="alp-search-clear" @click="clearSearch">
                        <font-awesome-icon icon="times" />
                    </button>
                </div>
                <el-select v-model="status" class="alp-select" size="small" @change="reload">
                    <el-option :label="$t('article.statusAll')" value="" />
                    <el-option :label="$t('article.statusDraft')" value="draft" />
                    <el-option :label="$t('article.statusPublished')" value="published" />
                </el-select>
                <el-select v-model="sort" class="alp-select alp-select-sort" size="small" @change="reload">
                    <el-option :label="$t('article.sortUpdated')" value="updated" />
                    <el-option :label="$t('article.sortCreated')" value="created" />
                    <el-option :label="$t('article.sortTitle')" value="title" />
                </el-select>
                <button type="button" class="alp-icon-btn" :title="$t('memo.reload')" @click="reload">
                    <font-awesome-icon icon="sync" />
                </button>
            </template>
        </div>

        <div v-if="trashMode" class="alp-banner" role="status">
            <font-awesome-icon icon="trash-alt" class="alp-banner-icon" />
            <span>{{ $t('article.trashBanner') }}</span>
        </div>

        <div class="alp-list">
            <div v-if="loading && !list.length" class="alp-state">
                <font-awesome-icon icon="spinner" spin />
                <span>{{ $t('article.loading') }}</span>
            </div>
            <div v-else-if="!list.length" class="alp-state alp-empty">
                <font-awesome-icon :icon="type === 'todo' ? 'list-check' : 'file-lines'" class="alp-empty-icon" />
                <p class="alp-empty-title">{{ trashMode ? $t('article.trashEmpty') : emptyTitle }}</p>
                <p class="alp-empty-tip">{{ trashMode ? $t('article.trashEmptyTip') : emptyTip }}</p>
                <button v-if="!trashMode" type="button" class="alp-empty-btn" @click="$emit('create')">
                    <font-awesome-icon icon="plus" /> {{ type === 'todo' ? $t('article.newTodo') : $t('article.newArticle') }}
                </button>
            </div>

            <template v-else>
                <div
                    v-for="item in list"
                    :key="item.id"
                    class="alp-item"
                    :data-id="item.id"
                    :class="{ 'is-active': item.id === activeId, 'is-done': type === 'todo' && item.done }"
                    :draggable="type === 'todo' && !trashMode"
                    @dragstart="onDragStart(item, $event)"
                    @dragend="onDragEnd"
                    @click="openItem(item)"
                >
                    <!-- 待办：整篇勾选框（需求：每个标题名称前面有一个勾选框） -->
                    <span
                        v-if="type === 'todo' && !trashMode"
                        class="alp-check"
                        :class="{ 'is-checked': item.done }"
                        role="checkbox"
                        :aria-checked="item.done ? 'true' : 'false'"
                        :title="item.done ? $t('article.markUndone') : $t('article.markDone')"
                        @click.stop="toggleDone(item)"
                    >
                        <font-awesome-icon v-if="item.done" icon="check" />
                    </span>

                    <!--
                        v1.4.1.15（需求）：待办移除「封面图片」功能，列表里也不再留封面位；
                        文章那边封面照旧。
                    -->
                    <div v-if="type !== 'todo'" class="alp-cover" :class="{ 'is-empty': !item.coverName }">
                        <img v-if="item.coverName" :src="coverUrl(item)" :alt="item.title || ''" loading="lazy" />
                        <font-awesome-icon v-else :icon="type === 'todo' ? 'list-check' : 'file-lines'" />
                    </div>

                    <div class="alp-main">
                        <div class="alp-title-row">
                            <span class="alp-title" :title="item.title">{{ item.title || $t('article.untitled') }}</span>
                            <span v-if="item.status === 'draft'" class="alp-badge">{{ $t('article.statusDraft') }}</span>
                            <span v-if="item.tags && item.tags.length" class="alp-tags">
                                <span v-for="t in item.tags.slice(0, 3)" :key="t" class="alp-tag">#{{ t }}</span>
                            </span>
                        </div>
                        <!--
                            v1.4.1.9（需求）：待办简介里已完成的任务名加删除线。
                            简介按 ` · ` 分段，与列表接口返回的 excerptTasks 按名称对应；
                            非待办 / 手填摘要时没有对应关系，整段原样显示。
                        -->
                        <p v-if="excerptParts(item).length" class="alp-excerpt">
                            <template v-for="(p, pi) in excerptParts(item)" :key="`ex-${pi}`">
                                <span v-if="pi" class="alp-excerpt-sep"> · </span>
                                <span :class="{ 'is-done': p.done }">{{ p.text }}</span>
                            </template>
                        </p>
                        <p v-else class="alp-excerpt">{{ item.excerpt || $t('article.noExcerpt') }}</p>
                        <div class="alp-meta">
                            <span v-if="item.folderName" class="alp-meta-item alp-folder">
                                <font-awesome-icon icon="folder" />{{ item.folderName }}
                            </span>
                            <!--
                                v1.4.1（需求）：待办底行的用户名移除，改为创建日期；
                                浏览 / 评论对待办没有意义，一并收掉，只留日期与字数。
                            -->
                            <template v-if="type === 'todo'">
                                <span class="alp-meta-item">
                                    <font-awesome-icon icon="calendar" />{{ fmtDate(item.createdAt) }}
                                </span>
                                <!-- v1.4.1.1（需求）：设了截止时间才显示「剩几天 / 剩几时」 -->
                                <span
                                    v-if="dueLeft(item)"
                                    class="alp-meta-item alp-due"
                                    :class="{ 'is-urgent': dueLeft(item).urgent, 'is-overdue': dueLeft(item).overdue }"
                                    :title="dueTitle(item)"
                                >
                                    <font-awesome-icon icon="calendar-day" />{{ dueLeft(item).text }}
                                </span>
                                <span class="alp-meta-item alp-word">
                                    <font-awesome-icon icon="font" />{{ $t('article.wordCount', { n: item.wordCount || 0 }) }}
                                </span>
                            </template>
                            <template v-else>
                                <span class="alp-meta-item">
                                    <font-awesome-icon icon="user" />{{ item.author || '—' }}
                                </span>
                                <span class="alp-meta-item">
                                    <font-awesome-icon icon="eye" />{{ item.views || 0 }}
                                </span>
                                <span class="alp-meta-item">
                                    <font-awesome-icon icon="comment" />{{ item.comments || 0 }}
                                </span>
                                <span class="alp-meta-item">
                                    <font-awesome-icon icon="clock" />{{ fmtTime(item.updatedAt) }}
                                </span>
                                <span class="alp-meta-item">
                                    <font-awesome-icon icon="font" />{{ $t('article.wordCount', { n: item.wordCount || 0 }) }}
                                </span>
                            </template>
                        </div>
                    </div>

                    <!-- 待办：正文待办项完成率 -->
                    <div v-if="type === 'todo'" class="alp-progress" :title="progressTitle(item)">
                        <svg class="alp-ring" viewBox="0 0 36 36" aria-hidden="true">
                            <circle class="alp-ring-bg" cx="18" cy="18" r="15.5" />
                            <circle
                                class="alp-ring-fg"
                                cx="18"
                                cy="18"
                                r="15.5"
                                :stroke-dasharray="`${ringDash(item)} 97.39`"
                            />
                        </svg>
                        <span class="alp-ring-text">
                            <b>{{ rateOf(item) }}</b><i>%</i>
                        </span>
                    </div>

                    <div v-if="!hideActions" class="alp-actions" @click.stop>
                        <template v-if="trashMode">
                            <button type="button" class="alp-btn" @click="restore(item)">
                                {{ $t('article.restore') }}
                            </button>
                            <button type="button" class="alp-btn is-danger" @click="purge(item)">
                                {{ $t('article.purge') }}
                            </button>
                        </template>
                        <template v-else>
                            <!--
                                v1.4.2-2（需求）：待办的「编辑」按钮收进「⋯」菜单，
                                行尾只留一个更多按钮，列表更清爽。
                                文章保持原样（它还挂着一个发布状态切换，动它容易误伤）。
                            -->
                            <button v-if="type !== 'todo'" type="button" class="alp-btn is-primary" @click="$emit('edit', item.id)">
                                {{ $t('article.edit') }}
                            </button>
                            <el-dropdown trigger="click" @command="(cmd) => onCommand(cmd, item)" @click.stop>
                                <button type="button" class="alp-icon-btn" @click.stop>
                                    <font-awesome-icon icon="ellipsis-v" />
                                </button>
                                <template #dropdown>
                                    <el-dropdown-menu>
                                        <el-dropdown-item v-if="type === 'todo'" command="edit">
                                            {{ $t('article.edit') }}
                                        </el-dropdown-item>
                                        <!-- v1.4.3（需求）：待办的更多菜单加「移动分类」 -->
                                        <el-dropdown-item v-if="type === 'todo'" command="move">
                                            <font-awesome-icon icon="folder-tree" class="alp-menu-icon" />
                                            {{ $t('article.moveToFolder') }}
                                        </el-dropdown-item>
                                        <!--
                                            v1.4.1.15（需求）：待办没有草稿 / 发布两态，列表行的「⋯」
                                            里也不该再给出这一项 —— 编辑页的发布按钮已经移除了，
                                            这里留着就成了「只能从列表偷偷改状态」的后门。
                                        -->
                                        <el-dropdown-item v-if="type !== 'todo'" command="togglePublish">
                                            {{ item.status === 'published' ? $t('article.unpublish') : $t('article.publish') }}
                                        </el-dropdown-item>
                                        <el-dropdown-item command="delete" divided>{{ $t('article.delete') }}</el-dropdown-item>
                                    </el-dropdown-menu>
                                </template>
                            </el-dropdown>
                        </template>
                    </div>
                </div>
            </template>
        </div>

        <!--
            v1.4.3（需求）：待办列表项的更多菜单 →「移动分类」。
            用一个下拉树选目标分类（含「未分类」），确认后只改 folderId，
            正文与勾选状态都不动。
        -->
        <el-dialog
            v-model="moveDlg.open"
            :title="$t('article.moveToFolder')"
            width="380px"
            append-to-body
            class="alp-move-dialog"
        >
            <p class="alp-move-tip">{{ $t('article.moveToFolderTip', { title: moveDlg.title || $t('article.untitled') }) }}</p>
            <el-tree-select
                v-model="moveDlg.target"
                :data="folderTreeOptions"
                :props="{ value: 'value', label: 'label', children: 'children' }"
                node-key="value"
                check-strictly
                default-expand-all
                :render-after-expand="false"
                class="alp-move-select"
                popper-class="tp-folder-popper"
            />
            <template #footer>
                <el-button size="small" @click="moveDlg.open = false">{{ $t('common.cancel') }}</el-button>
                <el-button size="small" type="primary" :loading="moveDlg.busy" @click="confirmMove">
                    {{ $t('common.confirm') }}
                </el-button>
            </template>
        </el-dialog>

        <div v-if="list.length && hasMore" class="alp-more">
            <el-button size="small" :loading="loading" @click="loadMore">{{ $t('notes.loadMore') }}</el-button>
        </div>
        <!--
            v1.4.2（需求）：待办列表的结尾不再说「已经到底了」，
            改成「已完成 x 项 / 未完成 x 项」——整份筛选结果的统计，不只是当前页。
        -->
        <div v-else-if="list.length" class="alp-end">
            <template v-if="type === 'todo' && !trashMode">
                {{ $t('article.todoStat', { done: doneCount, undone: undoneCount }) }}
            </template>
            <template v-else>{{ $t('article.endOfList') }}</template>
        </div>
    </div>
</template>

<script>
import { ElMessage, ElMessageBox } from 'element-plus';
import { fetchArticles, updateArticle, deleteArticle, restoreArticle, purgeArticle, articleError } from '@/utils/articleApi';

export default {
    name: 'ArticleListPanel',
    props: {
        type: { type: String, default: 'article' },
        /** '__all' / '__unfiled' / '__trash' / 分类 id */
        folderId: { type: String, default: '__all' },
        activeId: { type: String, default: '' },
        instanceId: { type: String, default: '' },
        /** 外部搜索词（/post 的顶栏搜索框驱动时用；自带工具条会同时隐藏） */
        searchText: { type: String, default: '' },
        /** true = 隐藏自带的搜索 / 状态 / 排序行（由宿主页面提供） */
        hideToolbar: { type: Boolean, default: false },
        /**
         * true = 窄栏紧凑版（/todo 的中栏只有 300 多像素）。
         * 横排的「封面 + 标题 + 摘要 + 完成率 + 操作」在 330px 里会被挤成一列字，
         * 紧凑版改成：勾选框左上、完成率右上、标题与摘要在中间、操作悬浮右下。
         */
        compact: { type: Boolean, default: false },
        /**
         * v1.4.1.1（需求：「我的发布」的待办分类去掉「编辑」「更多」）：
         * 列表项本身点一下就是进编辑，发布页里再挂两个按钮只是挤地方。
         */
        hideActions: { type: Boolean, default: false },
        /** v1.4.2（需求）：连子分类的条目一起加载（移动端「含子类」勾选框） */
        deep: { type: Boolean, default: false },
        /** v1.4.3：分类树（「移动分类」下拉的数据源；由宿主页面把树的 nodes 传进来） */
        folders: { type: Array, default: () => [] },
    },
    emits: ['edit', 'create', 'changed', 'loaded', 'update:deep'],
    data() {
        return {
            list: [],
            total: 0,
            /** v1.4.2：整份筛选结果里已完成 / 未完成的待办条数（后端聚合） */
            doneCount: 0,
            undoneCount: 0,
            page: 1,
            pageSize: 30,
            loading: false,
            hasMore: false,
            search: '',
            /** v1.4.3：待办的搜索框默认收起，只留一枚搜索图标 */
            searchOpen: false,
            status: '',
            /* v1.4.1（需求）：待办按创建日期倒序；文章保持「最近更新」 */
            /* v1.4.2-2：待办改成专用默认序（未完成在前 + 截止时间升序），见后端 listTodoDefault */
            sort: this.type === 'todo' ? 'default' : 'updated',
            /** v1.4.3：排序方向（默认排序不使用；其余字段按它排） */
            order: 'desc',
            /** v1.4.3：移动分类弹窗 */
            moveDlg: { open: false, id: '', title: '', target: '__unfiled', busy: false },
            /** v1.4.3：正在拖动的待办 id（给预览态用） */
            dragId: '',
            /** v1.4.3：排序下拉「悬停收起」的缓冲定时器 */
            sortHoverLeaveTimer: null,
        };
    },
    computed: {
        /** v1.4.3：首行「含子级」勾选框与宿主页的 includeSub 双向同步 */
        deepModel: {
            get() {
                return !!this.deep;
            },
            set(v) {
                this.$emit('update:deep', !!v);
            },
        },
        /** v1.4.3：待办排序下拉的字段（与需求列的五项一一对应，外加默认排序） */
        todoSortOptions() {
            return [
                { value: 'default', label: 'article.sortDefault' },
                { value: 'name', label: 'article.sortName' },
                { value: 'progress', label: 'article.sortProgress' },
                { value: 'due', label: 'article.sortDue' },
                { value: 'published', label: 'article.sortPublished' },
                { value: 'updated', label: 'article.sortUpdated' },
            ];
        },
        /**
         * v1.4.3：移动分类下拉的树。
         * 用 '__unfiled' 代表「未分类」（空串在 tree-select 里当没选，会误触发校验）。
         */
        folderTreeOptions() {
            const byParent = new Map();
            for (const f of this.folders || []) {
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
            return [{ value: '__unfiled', label: this.$t('article.unfiled') }, ...build('')];
        },
        trashMode() {
            return this.folderId === '__trash';
        },
        emptyTitle() {
            return this.type === 'todo' ? this.$t('article.emptyTodos') : this.$t('article.emptyArticles');
        },
        emptyTip() {
            return this.type === 'todo' ? this.$t('article.emptyTodosTip') : this.$t('article.emptyArticlesTip');
        },
    },
    watch: {
        folderId() {
            this.reload();
        },
        deep() {
            this.reload();
        },
        searchText(v) {
            if (String(this.search) === String(v || '')) return;
            this.search = String(v || '');
            this.reload();
        },
        hideToolbar(v) {
            // 由宿主提供搜索时，列表内的搜索框不再参与，避免两处过滤互相覆盖
            if (v) this.search = '';
        },
        type() {
            this.reload();
        },
    },
    mounted() {
        this.reload();
    },
    beforeUnmount() {
        /* v1.4.3：别把悬停收起的定时器留在后台 */
        this.clearSortHoverTimer();
    },
    methods: {
        /**
         * v1.4.1.9（需求）：把待办简介拆成「名称 + 是否已完成」的分段。
         * 只有接口返回了 excerptTasks（= 简介来自正文任务名）才拆，
         * 其余情况返回空数组，模板回落到整段纯文本。
         */
        excerptParts(item) {
            const tasks = item && Array.isArray(item.excerptTasks) ? item.excerptTasks : [];
            const text = String((item && item.excerpt) || '');
            if (!tasks.length || !text) return [];
            const doneMap = new Map();
            for (const t of tasks) doneMap.set(String(t.name || ''), !!t.done);
            return text.split(' · ').map((seg) => ({
                text: seg,
                done: doneMap.has(seg) && doneMap.get(seg) === true,
            }));
        },
        fmtTime(ts) {
            const n = Number(ts) || 0;
            if (!n) return '—';
            const d = new Date(n);
            const p = (x) => String(x).padStart(2, '0');
            const now = new Date();
            const sameYear = d.getFullYear() === now.getFullYear();
            return sameYear
                ? `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
                : `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
        },
        /** 待办底行的创建日期（只到天，够看） */
        fmtDate(ts) {
            const n = Number(ts) || 0;
            if (!n) return '—';
            const d = new Date(n);
            const p = (x) => String(x).padStart(2, '0');
            return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
        },
        coverUrl(item) {
            if (!item?.coverName) return '';
            return `/file/${encodeURIComponent(item.coverName)}`;
        },
        /**
         * v1.4.1.1（需求）：待办剩余时间 = 截止时间 - 发布时间。
         * 不足 1 天按「剩几时」显示；已过期只留一句「已逾期」，不再算负数。
         * 草稿没有发布时间时退到创建时间，免得整条不显示。
         */
        dueLeft(item) {
            const due = Number(item?.dueAt) || 0;
            if (!due) return null;
            const base = Number(item?.publishedAt) || Number(item?.createdAt) || Date.now();
            const diff = due - base;
            if (diff < 0) return { text: this.$t('article.dueOverdue'), overdue: true, urgent: false };
            const days = Math.floor(diff / 86400000);
            if (days >= 1) return { text: this.$t('article.dueDays', { n: days }), overdue: false, urgent: false };
            const hours = Math.max(1, Math.floor(diff / 3600000));
            return { text: this.$t('article.dueHours', { n: hours }), overdue: false, urgent: true };
        },
        dueTitle(item) {
            return this.$t('article.dueTip', { time: this.fmtTime(item?.dueAt) });
        },
        /** 完成率：正文待办项「已完成 / 总数」 */
        rateOf(item) {
            const total = Number(item?.todoTotal) || 0;
            const done = Number(item?.todoDone) || 0;
            if (!total) return 0;
            return Math.round((done / total) * 100);
        },
        ringDash(item) {
            const r = 15.5;
            const c = 2 * Math.PI * r;
            return ((this.rateOf(item) / 100) * c).toFixed(2);
        },
        progressTitle(item) {
            return this.$t('article.progressTip', { done: item.todoDone || 0, total: item.todoTotal || 0 });
        },
        async reload() {
            this.page = 1;
            await this.fetch(true);
        },
        async loadMore() {
            if (this.loading) return;
            this.page += 1;
            await this.fetch(false);
        },
        async fetch(reset) {
            this.loading = true;
            try {
                const params = {
                    type: this.type,
                    folderId: this.folderId,
                    deep: this.deep ? '1' : '',
                    status: this.trashMode ? 'deleted' : this.status,
                    search: this.search,
                    sort: this.sort,
                    /* v1.4.3：排序图标里的升 / 降序（'default' 排序不使用它） */
                    order: this.sort === 'default' ? '' : this.order,
                    page: this.page,
                    pageSize: this.pageSize,
                };
                const r = await fetchArticles(params);
                const rows = Array.isArray(r?.list) ? r.list : [];
                this.list = reset ? rows : this.list.concat(rows);
                this.total = Number(r?.total) || 0;
                this.doneCount = Number(r?.doneCount) || 0;
                this.undoneCount = Number(r?.undoneCount) || 0;
                this.hasMore = !!r?.hasMore;
                this.$emit('loaded', { total: this.total });
            } catch (e) {
                if (reset) this.list = [];
                ElMessage.error(articleError(e).message || this.$t('article.loadFail'));
            } finally {
                this.loading = false;
            }
        },
        clearSearch() {
            this.search = '';
            this.reload();
        },
        /* ── v1.4.3：图标化搜索 / 排序 ─────────────────────────── */
        /** 点搜索图标展开输入框（已展开时聚焦，不收起 —— 收起交给 Esc / 关闭语义） */
        toggleSearch() {
            this.searchOpen = !this.searchOpen;
            if (this.searchOpen) {
                this.$nextTick(() => this.$refs.searchInput?.focus?.());
            } else if (this.search) {
                /* 收起时保留关键词但重新取一次，避免「看不见的关键词还在过滤」 */
                this.search = '';
                this.reload();
            }
        },
        closeSearch() {
            this.searchOpen = false;
            if (this.search) {
                this.search = '';
                this.reload();
            }
        },
        onSortField(field) {
            if (this.sort === field) return;
            this.sort = field;
            this.reload();
        },
        /**
         * v1.4.3：桌面端排序下拉「悬停即展开 / 移走即收起」。
         * 只在真正带指针、能悬停的设备上启用（触屏 / 窄屏仍只走点击，避免和滚动打架）；
         * 移走留 320ms 缓冲，指针移进浮层时不关闭 —— 浮层里还要点升降序和排序项。
         */
        onSortHoverEnter() {
            if (!this.canHoverSort()) return;
            this.clearSortHoverTimer();
            const dd = this.$refs.sortDropdown;
            if (dd && typeof dd.handleOpen === 'function') dd.handleOpen();
        },
        onSortHoverLeave() {
            if (!this.canHoverSort()) return;
            this.clearSortHoverTimer();
            this.sortHoverLeaveTimer = setTimeout(() => {
                this.sortHoverLeaveTimer = null;
                if (document.querySelector('.alp-sort-menu:hover')) return;
                const dd = this.$refs.sortDropdown;
                if (dd && typeof dd.handleClose === 'function') dd.handleClose();
            }, 320);
        },
        clearSortHoverTimer() {
            if (this.sortHoverLeaveTimer) {
                clearTimeout(this.sortHoverLeaveTimer);
                this.sortHoverLeaveTimer = null;
            }
        },
        canHoverSort() {
            try {
                return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
            } catch (e) {
                return false;
            }
        },
        applySortOrder() {
            this.reload();
        },
        openItem(item) {
            if (this.trashMode) return;
            this.$emit('edit', item.id);
        },
        async toggleDone(item) {
            const next = !item.done;
            item.done = next;
            /*
             * v1.4.2.1（需求：勾选 / 取消勾选待办时，同步更新底部的「已完成 x 项 / 未完成 x 项」）
             *
             * 底部统计来自服务端对「整份筛选结果」的聚合（doneCount / undoneCount），
             * 勾选只是一次 updateArticle，不会重新拉列表，所以这里要就地加减。
             * 这里只改计数、不重排列表：待办列表固定按创建时间倒序，
             * 勾选不该让条目跳位置（否则刚点的那条会从指下溜走）。
             */
            /*
             * v1.4.3（需求：勾选 / 取消勾选后要同时更新一次排序）
             *
             * 上一版刻意「只改计数、不重排」，理由是怕刚点的那条从指下溜走；
             * 需求现在明确要求按当前排序重排 —— 默认序里未完成在前、已完成在后，
             * 勾上之后它本就该挪到下面去。所以保存成功后重取一次列表，
             * 统计随之由服务端重新聚合（不必再手工加减）。
             */
            this.applyStatDelta(next);
            try {
                const r = await updateArticle(item.id, { done: next });
                if (r?.version) item.version = r.version;
                this.$emit('changed');
                await this.reload();
            } catch (e) {
                item.done = !next;
                // 保存失败要连统计一起回滚，否则底部会一直多算 / 少算一条
                this.applyStatDelta(!next);
                ElMessage.error(articleError(e).message || this.$t('article.saveFail'));
            }
        },
        /** 按「这一条变成 done 还是未完成」调整底部统计（回滚时传相反值即可） */
        applyStatDelta(isDone) {
            if (isDone) {
                this.doneCount += 1;
                this.undoneCount = Math.max(0, this.undoneCount - 1);
            } else {
                this.doneCount = Math.max(0, this.doneCount - 1);
                this.undoneCount += 1;
            }
        },
        async onCommand(cmd, item) {
            /* v1.4.2-2：待办的「编辑」收进「⋯」菜单后，从同一个入口进编辑页 */
            if (cmd === 'edit') {
                this.$emit('edit', item.id);
                return;
            }
            /* v1.4.3：移动分类 —— 只改分类，不动正文 */
            if (cmd === 'move') {
                this.openMove(item);
                return;
            }
            if (cmd === 'togglePublish') {
                const next = item.status === 'published' ? 'draft' : 'published';
                try {
                    const r = await updateArticle(item.id, { status: next });
                    item.status = r?.status || next;
                    ElMessage.success(next === 'published' ? this.$t('article.published') : this.$t('article.unpublished'));
                    this.$emit('changed');
                } catch (e) {
                    ElMessage.error(articleError(e).message || this.$t('article.saveFail'));
                }
                return;
            }
            if (cmd === 'delete') {
                try {
                    await ElMessageBox.confirm(
                        this.$t('article.deleteTip', { title: item.title || this.$t('article.untitled') }),
                        this.$t('article.delete'),
                        { type: 'warning', confirmButtonText: this.$t('common.confirm'), cancelButtonText: this.$t('common.cancel') },
                    );
                } catch (e) {
                    return;
                }
                try {
                    await deleteArticle(item.id);
                    ElMessage.success(this.$t('article.deleted'));
                    this.reload();
                    this.$emit('changed');
                } catch (e) {
                    ElMessage.error(articleError(e).message || this.$t('article.saveFail'));
                }
            }
        },
        /* ── v1.4.3：移动分类 / 拖拽到分类 ───────────────────── */
        openMove(item) {
            this.moveDlg = {
                open: true,
                id: String(item.id || ''),
                title: String(item.title || ''),
                target: item.folderId ? String(item.folderId) : '__unfiled',
                busy: false,
            };
        },
        async confirmMove() {
            const id = String(this.moveDlg.id || '');
            if (!id) return;
            const target = String(this.moveDlg.target || '__unfiled');
            const folderId = target === '__unfiled' ? '' : target;
            this.moveDlg.busy = true;
            try {
                await updateArticle(id, { folderId });
                ElMessage.success(this.$t('article.movedToFolder'));
                this.moveDlg.open = false;
                this.reload();
                this.$emit('changed');
            } catch (e) {
                ElMessage.error(articleError(e).message || this.$t('article.saveFail'));
            } finally {
                this.moveDlg.busy = false;
            }
        },
        /**
         * 拖动待办行：把 id 塞进 dataTransfer，并留一份在 window 上。
         * 留副本是因为部分浏览器在 dragover 阶段读不到 getData（安全限制），
         * 但读取 types 是允许的 —— 目标端两级都用得上。
         */
        onDragStart(item, ev) {
            if (this.type !== 'todo' || this.trashMode) return;
            const id = String(item.id || '');
            try {
                ev.dataTransfer.setData('application/x-gohub-article', id);
                ev.dataTransfer.setData('text/plain', id);
                ev.dataTransfer.effectAllowed = 'move';
            } catch (e) {
                /* 忽略：下面还有 window 副本兜底 */
            }
            window.__gohubDragArticleId = id;
            this.dragId = id;
            ev.currentTarget?.classList?.add('is-dragging');
        },
        onDragEnd(ev) {
            window.__gohubDragArticleId = '';
            this.dragId = '';
            ev?.currentTarget?.classList?.remove('is-dragging');
        },
        async restore(item) {            try {
                await restoreArticle(item.id);
                ElMessage.success(this.$t('article.restored'));
                this.reload();
                this.$emit('changed');
            } catch (e) {
                ElMessage.error(articleError(e).message || this.$t('article.saveFail'));
            }
        },
        async purge(item) {
            try {
                await ElMessageBox.confirm(
                    this.$t('article.purgeTip', { title: item.title || this.$t('article.untitled') }),
                    this.$t('article.purge'),
                    { type: 'warning', confirmButtonText: this.$t('common.confirm'), cancelButtonText: this.$t('common.cancel') },
                );
            } catch (e) {
                return;
            }
            try {
                await purgeArticle(item.id);
                ElMessage.success(this.$t('article.purged'));
                this.reload();
                this.$emit('changed');
            } catch (e) {
                ElMessage.error(articleError(e).message || this.$t('article.saveFail'));
            }
        },
    },
};
</script>

<style scoped>
.alp-root {
    display: flex;
    /* 全站后台有若干处 text-align: center 的继承，这里显式归左，避免列表文字居中 */
    text-align: left;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--el-bg-color);
}
.alp-toolbar {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 14px;
    border-bottom: 1px solid var(--el-border-color-lighter);
}
.alp-search {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 7px;
    height: 30px;
    padding: 0 10px;
    border-radius: 8px;
    background: var(--el-fill-color-light);
}
.alp-search-icon {
    font-size: 12px;
    color: var(--el-text-color-placeholder);
}
.alp-search-input {
    flex: 1 1 auto;
    min-width: 0;
    border: none;
    outline: none;
    background: transparent;
    font-size: 13px;
    color: var(--el-text-color-primary);
}
.alp-search-clear {
    border: none;
    background: transparent;
    color: var(--el-text-color-placeholder);
    cursor: pointer;
}
.alp-select {
    width: 96px;
    flex: 0 0 auto;
}
.alp-select-sort {
    width: 104px;
}
/* v1.4.3：待办工具条 —— 含子级勾选框 / 图标式搜索 / 排序下拉 */
.alp-sub {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex: 0 0 auto;
    font-size: 12px;
    color: var(--el-text-color-regular);
    cursor: pointer;
    user-select: none;
}
.alp-sub :deep(.el-checkbox) {
    height: auto;
    margin-right: 0;
}
.alp-sub-text {
    white-space: nowrap;
}
.alp-search {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 7px;
    height: 30px;
    padding: 0 10px;
    border-radius: 8px;
    background: var(--el-fill-color-light);
}
/* 收起态：只剩一枚图标，背景透明，不占宽度 */
.alp-search:not(.is-open) {
    flex: 0 0 auto;
    padding: 0 6px;
    background: transparent;
}
.alp-search-toggle {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    padding: 0;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--el-text-color-regular);
    font-size: 12px;
    cursor: pointer;
}
.alp-search-toggle:hover,
.alp-search-toggle.is-active {
    color: var(--el-color-primary);
    background: var(--el-fill-color);
}
/* v1.4.3：排序下拉的悬停热区（与按钮同宽，不额外占位） */
.alp-sort-wrap {
    display: inline-flex;
    flex: 0 0 auto;
}

.alp-sort-drop {
    flex: 0 0 auto;
}
.alp-sort-menu {
    min-width: 190px;
}
.alp-sort-order {
    padding: 2px 12px 8px;
    text-align: center;
}
.alp-sort-divider {
    margin: 0 0 6px !important;
}
.alp-sort-menu :deep(.el-dropdown-menu__item) {
    justify-content: space-between;
}
.alp-sort-menu :deep(.el-dropdown-menu__item.is-selected) {
    color: var(--primary-color-accent, var(--el-color-primary));
}
.alp-sort-check {
    width: 12px;
    margin-left: 16px;
}
.alp-menu-icon {
    width: 12px;
    margin-right: 6px;
}
.alp-move-tip {
    margin: 0 0 10px;
    font-size: 12.5px;
    color: var(--el-text-color-secondary);
    word-break: break-all;
}
.alp-move-select {
    width: 100%;
}
/* 拖动中的行：半透明 + 虚线，明确「正在搬」 */
.alp-item.is-dragging {
    opacity: 0.45;
    outline: 1px dashed var(--el-color-primary);
    outline-offset: -1px;
}
.alp-icon-btn {
    width: 30px;
    height: 30px;
    border: none;
    border-radius: 7px;
    background: transparent;
    color: var(--el-text-color-regular);
    cursor: pointer;
    font-size: 13px;
}
.alp-icon-btn:hover {
    background: var(--el-fill-color);
    color: var(--el-color-primary);
}
.alp-banner {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 10px 14px 0;
    padding: 8px 12px;
    border-radius: 10px;
    background: var(--el-color-danger-light-9);
    color: var(--el-color-danger);
    font-size: 12.5px;
}
.alp-list {
    flex: 1 1 auto;
    min-height: 0;
    overflow: auto;
    padding: 8px 14px 4px;
    overscroll-behavior: contain;
}
.alp-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 80px 20px;
    color: var(--el-text-color-secondary);
    font-size: 13px;
}
.alp-empty-icon {
    font-size: 30px;
    opacity: 0.35;
}
.alp-empty-title {
    margin: 4px 0 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--el-text-color-regular);
}
.alp-empty-tip {
    margin: 0;
    font-size: 12.5px;
    color: var(--el-text-color-placeholder);
}
.alp-empty-btn {
    margin-top: 8px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding: 0 14px;
    border: none;
    border-radius: 8px;
    background: var(--el-color-primary);
    color: #fff;
    font-size: 12.5px;
    cursor: pointer;
}
.alp-item {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 12px 10px;
    border-radius: 10px;
    cursor: pointer;
    transition: background 0.15s;
}
.alp-item + .alp-item {
    border-top: 1px solid var(--el-border-color-lighter);
}
.alp-item:hover {
    background: var(--el-fill-color-light);
}
.alp-item.is-active {
    background: var(--el-color-primary-light-9);
}
/*
 * v1.4.1.1（需求：文章列表改为分割线分隔、两边无圆角）：
 * 文章列表按「表格」的观感走 —— 行与行之间一条贯穿的分隔线，行本身不带圆角，
 * 左右内边距从列表容器挪到行上，分隔线才能顶到两边。
 */
.alp-root.is-article .alp-list {
    padding: 0 0 4px;
}
.alp-root.is-article .alp-item {
    padding: 12px 16px;
    border-radius: 0;
}
.alp-root.is-article .alp-item:hover {
    background: var(--el-fill-color-lighter);
}
.alp-root.is-article .alp-item.is-active {
    background: var(--el-color-primary-light-9);
}
/* v1.4.1（需求）：勾选后不要删除线，整条待办转灰 */
.alp-item.is-done {
    background: var(--el-fill-color-lighter);
}
.alp-item.is-done .alp-title,
.alp-item.is-done .alp-excerpt,
.alp-item.is-done .alp-meta,
.alp-item.is-done .alp-tag,
.alp-item.is-done .alp-cover {
    color: var(--el-text-color-placeholder);
    opacity: 0.62;
}
.alp-item.is-done .alp-cover img {
    filter: grayscale(1);
}
.alp-check {
    flex: 0 0 auto;
    margin-top: 20px;
    width: 17px;
    height: 17px;
    border: 1.6px solid var(--el-border-color);
    border-radius: 5px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    font-size: 10px;
    transition: all 0.15s;
}
.alp-check:hover {
    border-color: var(--el-color-primary);
}
.alp-check.is-checked {
    /* v1.4.1.1（需求）：勾选后不要彩色，跟标题一样走灰 */
    background: var(--el-text-color-placeholder);
    border-color: var(--el-text-color-placeholder);
}
.alp-item.is-done .alp-check {
    opacity: 0.62;
}
.alp-cover {
    flex: 0 0 auto;
    width: 96px;
    height: 64px;
    border-radius: 8px;
    overflow: hidden;
    background: var(--el-fill-color-light);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--el-text-color-placeholder);
    font-size: 18px;
}
.alp-cover img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
}
.alp-main {
    flex: 1 1 auto;
    min-width: 0;
}
.alp-title-row {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}
.alp-title {
    font-size: 14.5px;
    font-weight: 600;
    color: var(--el-text-color-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.alp-badge {
    flex: 0 0 auto;
    padding: 0 6px;
    height: 18px;
    line-height: 18px;
    border-radius: 5px;
    background: var(--el-color-warning-light-9);
    color: var(--el-color-warning);
    font-size: 11px;
}
.alp-tags {
    flex: 0 0 auto;
    display: inline-flex;
    gap: 4px;
    overflow: hidden;
}
.alp-tag {
    font-size: 11px;
    color: var(--el-color-primary);
    opacity: 0.85;
    white-space: nowrap;
}
.alp-excerpt {
    margin: 4px 0 0;
    font-size: 12.5px;
    line-height: 1.6;
    color: var(--el-text-color-secondary);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
}
/* v1.4.1.9：待办简介里已勾选的任务名加删除线（仍保持简介的次要色） */
.alp-excerpt .is-done {
    text-decoration: line-through;
    text-decoration-thickness: 1px;
    opacity: 0.72;
}
.alp-excerpt-sep {
    opacity: 0.7;
}
.alp-meta {
    margin-top: 6px;
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
    font-size: 11.5px;
    color: var(--el-text-color-placeholder);
}
.alp-meta-item {
    display: inline-flex;
    align-items: center;
    gap: 4px;
}
.alp-folder {
    color: var(--el-color-primary);
    opacity: 0.85;
}
/* v1.4.1.1（需求）：待办剩余时间 —— 不足 1 天转警示色，已逾期转危险色 */
.alp-due {
    color: var(--el-text-color-secondary);
    font-variant-numeric: tabular-nums;
}
.alp-due.is-urgent {
    color: var(--el-color-warning);
}
.alp-due.is-overdue {
    color: var(--el-color-danger);
}
.alp-item.is-done .alp-due {
    color: var(--el-text-color-placeholder);
}
.alp-progress {
    position: relative;
    flex: 0 0 auto;
    width: 40px;
    height: 40px;
    margin-top: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
}
.alp-ring {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    transform: rotate(-90deg);
}
.alp-ring-bg {
    fill: none;
    stroke: var(--el-fill-color-dark);
    stroke-width: 3.4;
}
.alp-ring-fg {
    fill: none;
    stroke: var(--el-color-success);
    stroke-width: 3.4;
    stroke-linecap: round;
    transition: stroke-dasharray 0.3s;
}
.alp-ring-text {
    position: relative;
    font-size: 10px;
    color: var(--el-text-color-regular);
    font-variant-numeric: tabular-nums;
}
.alp-ring-text b {
    font-weight: 600;
}
.alp-ring-text i {
    font-style: normal;
    font-size: 8px;
    opacity: 0.7;
}
.alp-actions {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    gap: 4px;
    margin-top: 12px;
}
.alp-btn {
    height: 27px;
    padding: 0 11px;
    border: 1px solid var(--el-border-color);
    border-radius: 7px;
    background: var(--el-bg-color);
    color: var(--el-text-color-regular);
    font-size: 12px;
    cursor: pointer;
}
.alp-btn:hover {
    border-color: var(--el-color-primary);
    color: var(--el-color-primary);
}
.alp-btn.is-primary {
    border-color: transparent;
    background: var(--el-color-primary-light-9);
    color: var(--el-color-primary);
    font-weight: 600;
}
.alp-btn.is-primary:hover {
    background: var(--el-color-primary);
    color: #fff;
}
.alp-btn.is-danger:hover {
    border-color: var(--el-color-danger);
    color: var(--el-color-danger);
}
.alp-more {
    flex: 0 0 auto;
    display: flex;
    justify-content: center;
    padding: 8px 0 14px;
}
.alp-end {
    flex: 0 0 auto;
    /* v1.4.2-2（需求）：统计行行高调矮 —— 上下留白各收一半，正文不再被顶开 */
    padding: 2px 0 6px;
    line-height: 1.4;
    text-align: center;
    font-size: 11.5px;
    color: var(--el-text-color-placeholder);
}

/* ── v1.4.0：窄栏紧凑版（/todo 中栏） ───────────────────────── */
.alp-root.is-compact .alp-toolbar {
    gap: 6px;
    padding: 8px 10px;
}
.alp-root.is-compact .alp-select {
    width: 84px;
}
.alp-root.is-compact .alp-select-sort {
    display: none;
}
.alp-root.is-compact .alp-list {
    padding: 6px 8px 2px;
}
.alp-root.is-compact .alp-item {
    display: block;
    position: relative;
    padding: 10px 10px 9px;
}
.alp-root.is-compact .alp-cover {
    display: none;
}
.alp-root.is-compact .alp-check {
    position: absolute;
    left: 9px;
    top: 12px;
    margin: 0;
}
.alp-root.is-compact .alp-main {
    padding-left: 23px;
    padding-right: 38px;
}
.alp-root.is-compact .alp-title {
    font-size: 13.5px;
}
.alp-root.is-compact .alp-badge {
    height: 16px;
    line-height: 16px;
    font-size: 10px;
}
.alp-root.is-compact .alp-tags {
    display: none;
}
.alp-root.is-compact .alp-excerpt {
    margin-top: 3px;
    font-size: 12px;
    -webkit-line-clamp: 2;
}
.alp-root.is-compact .alp-meta {
    margin-top: 5px;
    gap: 9px;
    font-size: 11px;
    overflow: hidden;
    white-space: nowrap;
}
.alp-root.is-compact .alp-meta-item:nth-child(n + 4) {
    display: none;
}
.alp-root.is-compact .alp-progress {
    position: absolute;
    right: 8px;
    top: 9px;
    width: 32px;
    height: 32px;
    margin: 0;
}
.alp-root.is-compact .alp-ring-text {
    font-size: 9.5px;
}
/* 窄栏里 40% 的「%」会顶到圆环外沿，只留数字 */
.alp-root.is-compact .alp-ring-text i {
    display: none;
}
.alp-root.is-compact .alp-actions {
    position: absolute;
    right: 4px;
    bottom: 3px;
    margin: 0;
    opacity: 0;
    transition: opacity 0.15s;
}
.alp-root.is-compact .alp-item:hover .alp-actions {
    opacity: 1;
}
.alp-root.is-compact .alp-actions .alp-btn {
    height: 23px;
    padding: 0 8px;
    font-size: 11.5px;
}
.alp-root.is-compact .alp-actions .alp-icon-btn {
    width: 23px;
    height: 23px;
}
.alp-root.is-compact .alp-end,
.alp-root.is-compact .alp-more {
    padding-top: 6px;
}

@media (max-width: 900px) {
    .alp-toolbar {
        /*
         * v1.4.2.1（需求：移动端把「刷新」按钮与搜索框放同一行）
         * 原来这里 flex-wrap: wrap + 搜索框 flex-basis 100%，搜索框独占一行、
         * 刷新按钮被挤到第二行。现在强制单行，搜索框自适应剩余宽度
         * （min-width: 0 才能让它真正被压缩，否则内容宽度会把行撑开）。
         */
        flex-wrap: nowrap;
        padding: 8px 10px;
        gap: 6px;
    }
    .alp-search {
        flex: 1 1 auto;
        min-width: 0;
    }
    .alp-select-sort {
        display: none;
    }
    .alp-list {
        padding: 6px 8px 4px;
    }
    .alp-cover {
        width: 64px;
        height: 52px;
    }
    .alp-meta {
        gap: 8px;
    }
    /* 手机上只留「作者 + 时间」，浏览 / 评论 / 字数在小屏上只会让那一行折成两排 */
    .alp-meta-item:nth-child(n + 3) {
        display: none;
    }
    /*
     * v1.4.2-2（需求）：移动端待办列表也要看到「剩 x 天」。
     * 上面那条 nth-child 会把第 3 个之后的项全部藏掉，而待办的截止时间在
     * 「分类（可能没有）→ 创建日期 → 剩x天 → 字数」里的位置不固定，
     * 常常正好被切掉。这里对待办单独放出来，同时收掉手机上没有价值的字数。
     */
    .alp-root.is-todo .alp-meta-item.alp-due {
        display: inline-flex;
    }
    .alp-root.is-todo .alp-meta-item.alp-word {
        display: none;
    }
    .alp-progress {
        width: 34px;
        height: 34px;
    }
    /* v1.4.1（需求）：手机上的待办列表不加载封面，把宽度让给标题与完成率 */
    .alp-root.is-todo .alp-cover {
        display: none;
    }
}
</style>
