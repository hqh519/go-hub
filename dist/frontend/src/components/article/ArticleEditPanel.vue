<template>
    <!--
        文章 / 待办编辑面板（v1.4.0）
        ----------------------------------------------------------------------------
        一屏承载需求列出的全部模块：
          标题 / 摘要 / 封面图片 / 分类 / 标签 / 备注   ← 纯文本或选择器，不加载编辑器
          正文 + 页签                                  ← 复用记事编辑器（MemoEditor）

        页签按需求放在正文右侧，做成竖向切换条：点一下就换一页正文（水平切换风格），
        双击页签名改名，底部「+」新增，页签名右侧小叉删除（至少要留一页）。

        /article/edit/:id 是独立整页；/todo 把它嵌在右栏（embedded），
        两处共用这一个组件，避免两个页面各写一遍模块区。
    -->
    <div class="aep-root" :class="{ 'is-embedded': embedded, 'is-bar-hidden': barsHidden }">
        <!--
            v1.4.2.1（需求：文章编辑页直接复刻待办编辑页的结构）
            · 原来这条「编辑文章」栏里的标题 / 保存 / 发布 / 回收站全部挪走：
              标题与保存进编辑器标题行（工具栏下一行），发布与回收站进页面顶栏
              「新建文章」按钮后面，状态与字数在编辑器元信息行 / 底部已有。
            · 整条栏因此删除，不再保留空壳 —— 两端（文章 / 待办）第一行都是「附属信息」。
        -->

        <div v-if="loading" class="aep-loading">
            <font-awesome-icon icon="spinner" spin />
            <span>{{ $t('article.loading') }}</span>
        </div>

        <template v-else-if="articleId">
            <!-- 模块区：标题 / 摘要 / 封面 / 分类 / 标签 / 备注 -->
            <div class="aep-meta" :class="{ 'is-collapsed': metaCollapsed }">
                <div class="aep-meta-head">
                    <button type="button" class="aep-meta-toggle" @click="metaCollapsed = !metaCollapsed">
                        <font-awesome-icon :icon="metaCollapsed ? 'chevron-down' : 'chevron-up'" />
                        <span>{{ $t('article.modules') }}</span>
                    </button>
                    <!--
                        v1.4.1.1（需求）：待办要有「截止时间」。
                        模块区在待办里默认收起，所以这个控件放在收起也不会消失的标题行上，
                        而不是塞进下面的表单 —— 免得用户要先展开模块才找得到。
                    -->
                    <div v-if="type === 'todo'" class="aep-due" :class="{ 'is-urgent': dueLeft && dueLeft.urgent, 'is-overdue': dueLeft && dueLeft.overdue }">
                        <font-awesome-icon icon="calendar-day" class="aep-due-icon" />
                        <!-- v1.4.2：换成增强版时间选择器（面板底部可「此刻 + N 单位」快速算时间） -->
                        <QuickDateTimePicker
                            v-model="dueAtModel"
                            class="aep-due-picker"
                            type="datetime"
                            size="small"
                            format="YYYY-MM-DD HH:mm"
                            :placeholder="$t('article.dueAtPlaceholder')"
                            :teleported="true"
                        />
                        <span v-if="dueLeft" class="aep-due-left">{{ dueLeft.text }}</span>
                    </div>
                    <span class="aep-meta-hint">{{ $t('article.autosaveHint') }}</span>
                </div>
                <div v-show="!metaCollapsed" class="aep-meta-body">
                    <!--
                        v1.4.2.1（需求）：标题挪到编辑区工具栏下方（由编辑器渲染），
                        这里不再重复给一个输入框 —— 两端（文章 / 待办）同一个位置。
                    -->
                    <!--
                        v1.4.2（需求）：移动端不再单独给一个「填写摘要 / 封面 / 分类 / 标签」的折叠按钮。
                        「附属信息」这一栏本身就是折叠开关（点标题行收起 / 展开全部），
                        再套一层折叠等于要点两次，而且桌面上本来就没有这一层 —— 现在两端一致。
                    -->
                    <div class="aep-grid">
                        <label class="aep-field aep-field-wide">
                            <span class="aep-label">{{ $t('article.excerpt') }}</span>
                            <textarea
                                v-model="form.excerpt"
                                class="aep-textarea"
                                rows="2"
                                maxlength="500"
                                :placeholder="$t('article.excerptPlaceholder')"
                                @input="onMetaInput"
                            ></textarea>
                        </label>
                        <label class="aep-field aep-field-wide">
                            <span class="aep-label">{{ $t('article.note') }}</span>
                            <textarea
                                v-model="form.note"
                                class="aep-textarea"
                                rows="2"
                                maxlength="2000"
                                :placeholder="$t('article.notePlaceholder')"
                                @input="onMetaInput"
                            ></textarea>
                        </label>
                    </div>
                    <div class="aep-grid aep-grid-3">
                        <!-- v1.4.1.15（需求）：待办移除封面图片功能 -->
                        <div v-if="type !== 'todo'" class="aep-field">
                            <span class="aep-label">{{ $t('article.cover') }}</span>
                            <div class="aep-cover">
                                <button type="button" class="aep-cover-box" @click="pickerVisible = true">
                                    <img v-if="coverUrl" :src="coverUrl" alt="" />
                                    <span v-else class="aep-cover-empty">
                                        <font-awesome-icon icon="image" />
                                        <i>{{ $t('article.pickCover') }}</i>
                                    </span>
                                </button>
                                <div class="aep-cover-actions">
                                    <button type="button" class="aep-mini" @click="pickerVisible = true">{{ $t('article.choose') }}</button>
                                    <button v-if="form.coverFileId" type="button" class="aep-mini is-danger" @click="clearCover">
                                        {{ $t('article.remove') }}
                                    </button>
                                </div>
                            </div>
                        </div>
                        <label class="aep-field">
                            <span class="aep-label">{{ $t('article.category') }}</span>
                            <el-select
                                v-model="form.folderId"
                                class="aep-select"
                                size="small"
                                :placeholder="$t('article.unfiled')"
                                @change="onMetaInput"
                            >
                                <el-option :label="$t('article.unfiled')" value="" />
                                <el-option v-for="o in folderOptions" :key="o.id" :label="o.label" :value="o.id" />
                            </el-select>
                        </label>
                        <!--
                            v1.4.3（需求）：待办「重复」——数值 + 周期（天/周/月/季/年）。
                            放在附属信息里，与分类同排；「查看历史」弹窗列出历次出现与勾选状态。
                        -->
                        <div v-if="type === 'todo'" class="aep-field aep-repeat">
                            <span class="aep-label">{{ $t('article.repeat') }}</span>
                            <div class="aep-repeat-row">
                                <span class="aep-repeat-on">{{ $t('article.repeatEvery') }}</span>
                                <el-input-number
                                    v-model="form.repeatEvery"
                                    class="aep-repeat-num"
                                    size="small"
                                    :min="0"
                                    :max="999"
                                    :step="1"
                                    step-strictly
                                    controls-position="right"
                                    @change="onRepeatChange"
                                />
                                <el-select
                                    v-model="form.repeatUnit"
                                    class="aep-repeat-unit"
                                    size="small"
                                    :disabled="!form.repeatEvery"
                                    @change="onRepeatChange"
                                >
                                    <el-option v-for="u in repeatUnits" :key="u.value" :label="u.label" :value="u.value" />
                                </el-select>
                                <button
                                    type="button"
                                    class="aep-mini aep-repeat-hist"
                                    :disabled="!form.repeatEvery"
                                    @click="openRepeatHistory"
                                >
                                    {{ $t('article.repeatHistory') }}
                                </button>
                            </div>
                            <p class="aep-repeat-tip">
                                {{ repeatNextText || $t('article.repeatTip') }}
                            </p>
                        </div>
                        <!--
                            v1.4.2.1（需求）：标签改由编辑器渲染，位置在编辑区下方「标记」行的下一行
                            （与待办、记事完全一致）。这里不再单独放一个标签输入框，
                            否则同一篇文章会出现两个标签入口，且两边的候选列表互不同步。
                        -->
                    </div>
                </div>
            </div>

            <!-- v1.4.3：重复历史弹窗（历次出现的勾选状态） -->
            <el-dialog
                v-model="repeatDlg.open"
                :title="$t('article.repeatHistoryTitle')"
                width="440px"
                append-to-body
                class="aep-repeat-dialog"
            >
                <p class="aep-repeat-hist-tip">
                    {{ $t('article.repeatTimes', { n: repeatDlg.every || 1, unit: repeatUnitLabel(repeatDlg.unit) }) }}
                    · {{ $t('article.repeatHistoryTip', { n: repeatDlg.list.length, done: repeatDoneCount }) }}
                </p>
                <div v-loading="repeatDlg.loading" class="aep-repeat-hist-body">
                    <p v-if="!repeatDlg.list.length && !repeatDlg.loading" class="aep-repeat-hist-empty">
                        {{ $t('article.repeatHistoryEmpty') }}
                    </p>
                    <div v-for="it in repeatDlg.list" :key="it.id" class="aep-repeat-hist-item">
                        <span class="aep-repeat-hist-idx">{{ $t('article.repeatIndex', { n: it.index }) }}</span>
                        <span class="aep-repeat-hist-date">{{ fmtRepeatDate(it) }}</span>
                        <span class="aep-repeat-hist-state" :class="{ 'is-done': it.done }">
                            {{ it.done ? $t('article.repeatDone') : $t('article.repeatUndone') }}
                        </span>
                    </div>
                </div>
            </el-dialog>

            <!-- 正文 + 右侧页签 -->
            <div class="aep-work">
                <div class="aep-editor">
                    <MemoEditor
                        v-if="editorNote"
                        ref="editor"
                        :note="editorNote"
                        :instance-id="instanceId"
                        :doc-kind="type === 'todo' ? 'todo' : 'article'"
                        :toolbar-config="toolbarConfig"
                        :editor-config="editorConfig"
                        :title-save="true"
                        :api="editorApi"
                        @saved="onEditorSaved"
                        @save="saveAll"
                        @dirty="onEditorDirty"
                    />
                </div>
                <!--
                    v1.4.1（需求）：桌面端页签栏可以拖动左边框改宽度。
                    宽度写进 localStorage，下次进来还是上次的宽度。
                -->
                <aside
                    class="aep-tabs"
                    :class="{ 'is-mobile': isMobile }"
                    :style="isMobile ? null : { flexBasis: `${tabsWidth}px`, width: `${tabsWidth}px` }"
                >
                    <span
                        v-if="!isMobile"
                        class="aep-tabs-resizer"
                        :title="$t('article.resizeTabs')"
                        @pointerdown.prevent="startTabsResize"
                    ></span>
                    <div class="aep-tabs-head">
                        <span>{{ $t('article.tabs') }}</span>
                        <!--
                            v1.4.2（需求）：「添加页签」统一放到页签列表末尾（原来桌面端在标题右侧）。
                            两端同一个位置，习惯不用切换；标题行因此只剩「页签」两个字。
                        -->
                    </div>
                    <div class="aep-tabs-list" ref="tabsList">
                        <div
                            v-for="(t, i) in tabs"
                            :key="t.id || `tab-${i}`"
                            class="aep-tab"
                            :data-tab-index="i"
                            :class="{
                                'is-active': i === activeTab,
                                'is-dragging': dragTab.active && dragTab.index === i,
                                'is-drop': dragTab.active && dragTab.to === i && dragTab.index !== i,
                            }"
                            @click="onTabClick(i)"
                            @mousedown="onTabMouseDown(i, $event)"
                            @touchstart.passive="onTabPressStart(i, $event)"
                            @touchmove.passive="onTabPressMove($event)"
                            @touchend="onTabPressEnd(i, $event)"
                            @touchcancel="onTabPressEnd(i, $event)"
                        >
                            <span v-if="editingTab !== i" class="aep-tab-name" :title="t.title" @dblclick.stop="startRename(i)">
                                {{ t.title || $t('article.untitledTab') }}
                            </span>
                            <input
                                v-else
                                ref="tabInput"
                                v-model="tabDraft"
                                class="aep-tab-input"
                                maxlength="40"
                                @keydown.enter.prevent="finishRename(i)"
                                @blur="finishRename(i)"
                                @click.stop
                            />
                            <!--
                                v1.4.1（需求）：移动端不出小叉，改为长按页签弹菜单；
                                正文（第一个页签）无论哪个终端都不允许删除。
                            -->
                            <button
                                v-if="i > 0 && tabs.length > 1 && !isMobile"
                                type="button"
                                class="aep-tab-x"
                                :title="$t('article.deleteTab')"
                                @click.stop="removeTab(i)"
                            >
                                <font-awesome-icon icon="times" />
                            </button>
                        </div>
                        <!-- v1.4.2（需求）：新增页签按钮固定在列表末尾，桌面端与移动端一致 -->
                        <button
                            type="button"
                            class="aep-tab aep-tab-add-end"
                            :title="$t('article.addTab')"
                            :aria-label="$t('article.addTab')"
                            @click.stop="addTab"
                        >
                            <font-awesome-icon icon="plus" />
                        </button>
                    </div>
                    <p class="aep-tabs-tip">{{ isMobile ? $t('article.tabTipMobile') : $t('article.tabTip') }}</p>
                    <!--
                        v1.4.3（需求）：除正文页签外可以长按拖动排序。
                        移动端长按已有「改名 / 删除」菜单，再挂拖动会互相抢手势，所以只在桌面端提示。
                    -->
                    <p v-if="!isMobile" class="aep-tabs-tip aep-tabs-tip-drag">{{ $t('article.tabDragTip') }}</p>
                </aside>
            </div>

            <!-- v1.4.1：移动端长按页签弹出的操作菜单（重命名 / 删除） -->
            <div v-if="tabMenu.open" class="aep-sheet-mask" @click.self="closeTabMenu" @touchmove.prevent>
                <div class="aep-sheet">
                    <p class="aep-sheet-title">{{ tabs[tabMenu.index]?.title || $t('article.untitledTab') }}</p>
                    <button type="button" class="aep-sheet-item" @click="menuRenameTab">
                        <font-awesome-icon icon="pen" />
                        <span>{{ $t('article.renameTab') }}</span>
                    </button>
                    <button
                        v-if="tabMenu.index > 0 && tabs.length > 1"
                        type="button"
                        class="aep-sheet-item is-danger"
                        @click="menuDeleteTab"
                    >
                        <font-awesome-icon icon="trash" />
                        <span>{{ $t('article.deleteTab') }}</span>
                    </button>
                    <p v-else class="aep-sheet-note">{{ $t('article.bodyTabLocked') }}</p>
                    <button type="button" class="aep-sheet-item is-cancel" @click="closeTabMenu">
                        {{ $t('common.cancel') }}
                    </button>
                </div>
            </div>

            <FilePickerDialog
                v-model="pickerVisible"
                :instance-id="instanceId"
                :upload-kind="type === 'todo' ? 'todo' : 'article'"
                @confirm="onCoverPicked"
            />
        </template>

        <div v-else-if="!loading" class="aep-empty">
            <font-awesome-icon :icon="type === 'todo' ? 'list-check' : 'file-lines'" />
            <p>{{ type === 'todo' ? $t('article.pickTodo') : $t('article.pickArticle') }}</p>
        </div>
    </div>
</template>

<script>
import { ElMessage, ElMessageBox } from 'element-plus';
import MemoEditor from '@/components/memo/MemoEditor.vue';
import FilePickerDialog from '@/components/notes/FilePickerDialog.vue';
import {
    fetchArticle,
    updateArticle,
    saveArticleTabs,
    saveArticleTags,
    fetchArticleTagCandidates,
    deleteArticle,
    pushArticleHistory,
    fetchArticleHistory,
    fetchArticleHistoryItem,
    restoreArticleHistory,
    fetchArticleRepeatHistory,
    articleError,
} from '@/utils/articleApi';
import { DEFAULT_TOOLBAR_LINES } from '@/utils/memoEditorConfig';

let tabSeq = 0;

export default {
    name: 'ArticleEditPanel',
    components: { MemoEditor, FilePickerDialog },
    props: {
        /** 文章 id（空 = 未选中，显示占位） */
        articleId: { type: String, default: '' },
        type: { type: String, default: 'article' },
        instanceId: { type: String, default: '' },
        /** 分类扁平数组（由页面传入，避免每个面板各拉一次） */
        folders: { type: Array, default: () => [] },
        /** 嵌在 /todo 右栏时为 true：去掉返回按钮、压缩间距 */
        embedded: { type: Boolean, default: false },
        /** 编辑器工具栏 / 设置（与记事页同一份用户配置） */
        toolbarConfig: { type: Array, default: () => DEFAULT_TOOLBAR_LINES },
        editorConfig: { type: Object, default: () => ({}) },
    },
    /* v1.4.2.1：新增 state —— 页面顶栏要按「当前是草稿还是已发布」切换按钮文案 */
    emits: ['close', 'changed', 'saved', 'state', 'bars-hidden'],
    data() {
        return {
            loading: false,
            /*
             * v1.4.2.1（需求：文章编辑页直接复刻待办）
             * 「附属信息」两端都默认收起 —— 打开就是「附属信息栏 → 工具栏 → 标题 → 正文」，
             * 摘要 / 封面 / 分类需要时点一下栏目标题展开。
             */
            metaCollapsed: true,
            /**
             * v1.4.0：摘要 / 封面 / 分类 / 标签这一大块在手机上默认收起。
             * 标题必须始终可见（不然连改标题都要先点开），所以它不在这块里。
             */
            fieldsOpen: true,
            isMobile: false,
            form: {
                title: '',
                excerpt: '',
                note: '',
                coverFileId: '',
                coverName: '',
                folderId: '',
                status: 'draft',
                done: false,
                /* v1.4.1.1：待办编辑区标题栏的心情 / 天气 / 标记（与笔记同一套 key） */
                mood: '',
                moodName: '',
                weather: '',
                weatherName: '',
                markerName: '',
                /* v1.4.1.4：待办编辑区的「位置」（存 locations 字典表） */
                location: '',
                /* v1.4.1.1：截止时间（毫秒时间戳，0 = 不设截止） */
                dueAt: 0,
                /* v1.4.3：重复（数值 + 单位；0 / '' = 不重复） */
                repeatEvery: 0,
                repeatUnit: 'week',
            },
            version: 1,
            /** v1.4.1.1：待办编辑区的「保存时间」用（编辑器的元信息行要显示） */
            articleUpdatedAt: 0,
            /** v1.4.1.1：截止时间的「剩几天」基准 —— 需求要求用发布时间算 */
            articlePublishedAt: 0,
            wordCount: 0,
            todoTotal: 0,
            todoDone: 0,
            tabs: [],
            activeTab: 0,
            /** 交给编辑器的「一篇」：只在加载 / 切页签时整体替换，避免打字时被回灌 */
            editorNote: null,
            tabSeq: 0,
            editingTab: -1,
            tabDraft: '',
            tags: [],
            tagInput: '',
            tagCandidates: [],
            pickerVisible: false,
            dirty: false,
            editorDirty: false,
            saving: false,
            metaTimer: null,
            tagTimer: null,
            /**
             * v1.4.1：页签保存的串行锁。正文自动保存（1.5s）与元信息保存（0.8s）
             * 共用同一个 version，两个请求同时飞出去必然有一个 409；
             * 排队后第二笔会等第一笔回来、用新版本号再发，不会自相残杀。
             */
            tabSaveLock: null,
            /** v1.4.1：移动端长按页签的操作菜单 */
            tabMenu: { open: false, index: -1 },
            pressTimer: null,
            /** v1.4.3：桌面端页签长按拖动的计时器（到点才把 dragTab.active 置真） */
            tabDragTimer: null,
            /** v1.4.3：拖动结束后挡掉随之而来的那一次 click */
            suppressTabClick: false,
            pressFired: false,
            pressStart: { x: 0, y: 0 },
            /**
             * v1.4.1：文章被删掉之后不要再往服务端写。
             * 删除后组件会卸载，卸载钩子里的 flushNow 如果照常提交，
             * 会把带着 status=published 的元信息写回已软删的行 —— 等于把文章复活。
             */
            closedByDelete: false,
            /** v1.4.1：桌面端页签栏宽度（可拖动，记住上次） */
            tabsWidth: 128,
            /**
             * v1.4.1（需求：移动端上滚隐藏「顶部栏 / 返回列表栏」）：
             * 只有手机上才启用；桌面端保持常显，避免多一坨会动的像素。
             */
            barsHidden: false,
            /**
             * v1.4.3（需求：待办「重复」）：
             * 服务端算出的「下一次到点时间」（毫秒时间戳，0 = 没配重复或还没算）。
             * 前端不自己推算 —— 月 / 季 / 年要按自然月夹月末，两边各算一次必然对不上。
             */
            repeatNextAt: 0,
            /** v1.4.3：重复历史弹窗（历次出现 + 勾选状态） */
            repeatDlg: { open: false, every: 0, unit: '', loading: false, list: [] },
            /**
             * v1.4.3（需求：页签可长按拖动排序）：
             * index = 正在拖的那一页，to = 松手后落到的位置。
             * active 只有「长按满 340ms 且没移动」才置真 —— 否则一次普通点击就会被当成拖拽，
             * 点页签切页会变得时灵时不灵。
             */
            dragTab: { index: -1, from: -1, to: -1, active: false, startY: 0 },
        };
    },
    computed: {
        coverUrl() {
            if (!this.form.coverName) return '';
            return `/file/${encodeURIComponent(this.form.coverName)}`;
        },
        folderOptions() {
            // 平铺成「缩进 + 名称」，比 tree-select 更省一次展开操作，窄栏里也不挤
            const byParent = new Map();
            for (const f of this.folders) {
                const p = String(f.parentId || '');
                if (!byParent.has(p)) byParent.set(p, []);
                byParent.get(p).push(f);
            }
            const out = [];
            const walk = (pid, depth) => {
                for (const f of byParent.get(pid) || []) {
                    out.push({ id: String(f.id), label: `${'　'.repeat(depth)}${depth ? '└ ' : ''}${f.name}` });
                    walk(String(f.id), depth + 1);
                }
            };
            walk('', 0);
            return out;
        },
        tagSuggest() {
            const kw = String(this.tagInput || '').trim().toLowerCase();
            return this.tagCandidates
                .filter((c) => !this.tags.includes(c.name))
                .filter((c) => (!kw ? true : String(c.name).toLowerCase().includes(kw)))
                .slice(0, 8);
        },
        stateText() {
            if (this.saving) return this.$t('memo.saving');
            if (this.dirty || this.editorDirty) return this.$t('memo.unsaved');
            return this.$t('memo.saved');
        },
        stateClass() {
            if (this.saving) return 'is-saving';
            if (this.dirty || this.editorDirty) return 'is-dirty';
            return 'is-saved';
        },
        /**
         * v1.4.1.1（需求）：待办的截止时间。
         * 表单里存毫秒时间戳（0 = 未设），选择器要 Date，故用带 setter 的计算属性转一道。
         */
        dueAtModel: {
            get() {
                return this.form.dueAt ? new Date(this.form.dueAt) : null;
            },
            set(v) {
                const ts = v ? new Date(v).getTime() : 0;
                this.form.dueAt = Number.isFinite(ts) && ts > 0 ? ts : 0;
                this.onMetaInput();
            },
        },
        /**
         * 剩余时间提示：与列表同一口径（截止时间 - 发布时间），
         * 不足 1 天按「剩几时」，过期只留「已逾期」。
         */
        dueLeft() {
            const due = Number(this.form.dueAt) || 0;
            if (!due) return null;
            const base = this.articlePublishedAt || Date.now();
            const diff = due - base;
            if (diff < 0) return { text: this.$t('article.dueOverdue'), overdue: true, urgent: false };
            const days = Math.floor(diff / 86400000);
            if (days >= 1) return { text: this.$t('article.dueDays', { n: days }), overdue: false, urgent: false };
            const hours = Math.max(1, Math.floor(diff / 3600000));
            return { text: this.$t('article.dueHours', { n: hours }), overdue: false, urgent: true };
        },
        /**
         * v1.4.3（需求：待办「重复」）：
         * 周期单位的候选。写成 computed 而不是 data —— 语言切换后要立刻变，
         * 放进 data 只会在组件创建那一刻取一次文案。
         */
        repeatUnits() {
            return [
                { value: 'day', label: this.$t('article.repeatUnitDay') },
                { value: 'week', label: this.$t('article.repeatUnitWeek') },
                { value: 'month', label: this.$t('article.repeatUnitMonth') },
                { value: 'quarter', label: this.$t('article.repeatUnitQuarter') },
                { value: 'year', label: this.$t('article.repeatUnitYear') },
            ];
        },
        /** 「下次出现：2026-12-20 09:00」—— 没配重复或服务端还没算出指针时留空，模板退回静态提示 */
        repeatNextText() {
            if (!this.form.repeatEvery || !this.repeatNextAt) return '';
            return this.$t('article.repeatNext', { time: this.fmtMinute(this.repeatNextAt) });
        },
        /** 弹窗标题里的「已完成 n 次」 */
        repeatDoneCount() {
            return this.repeatDlg.list.filter((it) => it.done).length;
        },
        /**
         * 给编辑器的接口注入（v1.4.0）：
         * 编辑器以为自己在「保存一篇笔记」，实际落到「保存当前页签」——
         * 标题不在这里改（由上方标题模块单独保存），反链与历史本版关闭。
         */
        editorApi() {
            return {
                backlinks: false,
                /*
                 * v1.4.2.1（需求：文章编辑页复刻待办）：
                 * 标记栏原来只对待办开放，现在文章也要有 —— 候选按 articles 的 type 取
                 * （todo 一套、article 一套，互不串台）。
                 */
                marker: true,
                markerKind: this.type,
                /*
                 * v1.4.1.6（需求）：位置候选按模块分 —— 待办用的是 todo 类型的位置。
                 * 编辑器据此决定「聚焦时只给本模块历史」，输入时仍跨类型搜索。
                 */
                locationType: this.type,
                /*
                 * v1.4.2-2（需求）：文章也开放历史版本。
                 * 待办之前挂在这条口子上但后端没有对应表，点了只有空列表 ——
                 * 现在两边都落到 article_histories（快照带整份页签）。
                 */
                history: true,
                /*
                 * 历史快照四件套（v1.4.2-2）。
                 * 与反链 / 标签的注入同一个约定：编辑器只传「这一篇的 id」，
                 * 具体落到哪张表由这里决定。
                 * push 时把**整份页签**一起递上去 —— 只存当前页会让「恢复」丢掉别的页签；
                 * content 仍传当前页的 markdown，供预览用。
                 */
                pushHistory: (_id, payload = {}) => {
                    /*
                     * 切篇时编辑器可能带着「上一篇」的 id 来补压（MemoirEditor 的 override），
                     * 而这里的 tabs 已经换成新篇的了 —— 拿新页签配旧 id 只会写脏数据。
                     * 这种跨篇补压直接跳过：定时器与离开页面那两路仍然覆盖得到。
                     */
                    if (_id && String(_id) !== String(this.articleId)) return Promise.resolve({ ok: true, skipped: true });
                    this.captureActiveTab();
                    const md = payload.content != null ? String(payload.content) : String(this.tabs[this.activeTab]?.content || '');
                    const tabs = this.tabs.map((t, i) => ({
                        title: t.title || '',
                        content: i === this.activeTab ? md : String(t.content || ''),
                    }));
                    return pushArticleHistory(this.articleId, {
                        title: payload.title != null ? payload.title : this.form.title,
                        content: md,
                        tabs,
                        version: payload.version != null ? payload.version : this.version,
                    });
                },
                fetchHistory: () => fetchArticleHistory(this.articleId),
                fetchHistoryItem: (_id, hid) => fetchArticleHistoryItem(this.articleId, hid),
                /*
                 * 恢复：服务端按快照重建页签（新 id），所以拉一次详情把 tabs / 标题 /
                 * 统计全部对齐，再把「当前页」的正文回给编辑器。
                 */
                restoreHistory: async (_id, hid) => {
                    const r = await restoreArticleHistory(this.articleId, hid);
                    await this.load();
                    this.$emit('state', { status: this.form.status, title: this.form.title });
                    return {
                        version: Number(r?.version) || this.version,
                        updatedAt: r?.updatedAt,
                        content: String(this.tabs[this.activeTab]?.content || ''),
                    };
                },
                saveNote: async (_id, payload) => {
                    /*
                     * 编辑器以为自己在「保存一篇笔记」，实际接到「保存整批页签」上：
                     * 当前页签用编辑器刚吐出来的正文，其它页签原样带回。
                     * 走 persistTabs 而不是直接发请求，是为了和手动保存 / 元信息保存
                     * 排在同一条队列里 —— 两笔同版本请求同时飞，必有一笔 409。
                     */
                    const cur = this.tabs[this.activeTab];
                    if (cur && payload && typeof payload.content === 'string') cur.content = payload.content;
                    /*
                     * v1.4.2.1：文章的标题 / 心情 / 天气 / 标记 / 位置也由编辑器那一行改，
                     * 落库位置是 articles（不是 notes）。这里把它们同步回 form，
                     * 先走一次元信息保存，再保存页签 —— 两笔都在同一条队列上，不会撞版本。
                     * （v1.4.2.1 之前只有待办走这一支，文章标题在模块区、其余字段都不显示。）
                     */
                    if (payload) {
                        let metaDirty = false;
                        if (typeof payload.title === 'string' && payload.title !== this.form.title) {
                            this.form.title = payload.title;
                            metaDirty = true;
                        }
                        if (typeof payload.mood === 'string' && (payload.mood !== this.form.mood || String(payload.moodName || '') !== this.form.moodName)) {
                            this.form.mood = payload.mood;
                            this.form.moodName = String(payload.moodName || '');
                            metaDirty = true;
                        }
                        if (typeof payload.weather === 'string' && (payload.weather !== this.form.weather || String(payload.weatherName || '') !== this.form.weatherName)) {
                            this.form.weather = payload.weather;
                            this.form.weatherName = String(payload.weatherName || '');
                            metaDirty = true;
                        }
                        if (typeof payload.markerName === 'string' && payload.markerName !== this.form.markerName) {
                            this.form.markerName = payload.markerName;
                            metaDirty = true;
                        }
                        /* v1.4.1.4：待办的位置同样由编辑器那一行改，回写到 articles */
                        if (typeof payload.location === 'string' && payload.location !== this.form.location) {
                            this.form.location = payload.location;
                            metaDirty = true;
                        }
                        if (metaDirty) {
                            this.dirty = true;
                            await this.flushMeta();
                        }
                    }
                    const r = await this.persistTabs();
                    return { version: r?.version, updatedAt: r?.updatedAt };
                },
                fetchNoteTags: async () => ({ tags: this.tags.map((name) => ({ name })) }),
                saveNoteTags: async (_id, names) => {
                    const r = await saveArticleTags(this.articleId, names);
                    this.tags = Array.isArray(r?.tags) ? r.tags : names;
                    return { tags: this.tags.map((name) => ({ name })) };
                },
            };
        },
    },
    watch: {
        articleId: {
            immediate: true,
            handler(id) {
                if (id) this.load();
                else this.resetAll();
            },
        },
    },
    mounted() {
        this.syncViewport();
        /*
         * v1.4.2.1（需求：文章编辑页改成与待办同一套结构）：
         * 标题已经在编辑器的工具栏下一行，模块区只剩摘要 / 备注 / 封面 / 分类，
         * 默认收起，打开文章第一眼就是「附属信息栏 → 工具栏 → 标题 → 正文」。
         * （初始值已在 data 里设为 true，这里不用再按 type 分支。）
         */
        this.restoreTabsWidth();
        window.addEventListener('resize', this.syncViewport);
        window.addEventListener('beforeunload', this.flushOnLeave);
        /* v1.4.1：正文滚动容器在编辑器内部，scroll 不冒泡 —— 用捕获阶段统一收 */
        this.$el.addEventListener('scroll', this.onPanelScroll, true);
        this.measureBarHeight();
    },
    updated() {
        this.measureBarHeight();
    },
    beforeUnmount() {
        window.removeEventListener('resize', this.syncViewport);
        window.removeEventListener('beforeunload', this.flushOnLeave);
        this.$el.removeEventListener('scroll', this.onPanelScroll, true);
        this.stopTabsResize();
        /* v1.4.3：拖动中的全局监听也要摘掉，不然组件没了还会被 mousemove 叫醒 */
        this.cancelTabDrag();
        // 组件没了，页面顶栏也不能继续藏着
        this.$emit('bars-hidden', false);
        // 离开页面把没落库的东西写掉 —— 自动保存虽快，切页往往就在 800ms 内
        this.flushNow();
    },
    methods: {
        syncViewport() {
            this.isMobile = window.innerWidth <= 900;
            if (!this.isMobile) this.setBarsHidden(false);
        },
        /* ── v1.4.1：桌面端页签栏拖动改宽 ───────────────────── */
        restoreTabsWidth() {
            try {
                const v = parseInt(localStorage.getItem('gohub_article_tabs_w') || '', 10);
                if (v >= 96 && v <= 380) this.tabsWidth = v;
            } catch (e) {
                /* 隐私模式下 localStorage 会抛，忽略即可 */
            }
        },
        startTabsResize(e) {
            if (this.isMobile) return;
            const startX = e.clientX;
            const startW = this.tabsWidth;
            const move = (ev) => {
                // 页签栏贴在右边：往左拖 = 变宽
                this.tabsWidth = Math.round(Math.min(380, Math.max(96, startW + (startX - ev.clientX))));
            };
            const up = () => {
                window.removeEventListener('pointermove', move);
                window.removeEventListener('pointerup', up);
                window.removeEventListener('pointercancel', up);
                this._barResizeOff = null;
                try {
                    localStorage.setItem('gohub_article_tabs_w', String(this.tabsWidth));
                } catch (e2) {
                    /* 忽略 */
                }
            };
            this.stopTabsResize();
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up);
            window.addEventListener('pointercancel', up);
            this._barResizeOff = up;
        },
        stopTabsResize() {
            if (!this._barResizeOff) return;
            try {
                this._barResizeOff();
            } catch (e) {
                /* 忽略 */
            }
            this._barResizeOff = null;
        },
        /**
         * v1.4.1（需求：移动端上滚隐藏顶部栏 / 返回列表栏）
         * 与记事页顶栏同一套判定：忽略横向容器、可滚范围过小的容器；
         * 反向位移、切换后一瞬的 clamp 位移都当噪声丢掉，避免顶栏来回闪。
         */
        onPanelScroll(e) {
            /*
             * v1.4.1.15（需求）：上滚收起顶部栏不再只限移动端 ——
             * 需求没指定终端就表示所有终端都要，桌面端滚动编辑区同样收起 / 回滚展开。
             * （判据本身与记事页那套一致：忽略横向容器、可滚范围过小的容器、
             *   反向位移与切换后一瞬的 clamp 位移。）
             */
            const el = e.target;
            if (!el || typeof el.scrollTop !== 'number') return;
            const scrollX = el.scrollWidth - el.clientWidth;
            const scrollY = el.scrollHeight - el.clientHeight;
            if (scrollX > 4 && scrollY < 80) return;
            const top = el.scrollTop;
            if (scrollY < 120) {
                if (top < 50 && (!this._barSwitchAt || Date.now() - this._barSwitchAt > 400)) this.setBarsHidden(false);
                return;
            }
            const last = typeof el.__aepLastTop === 'number' ? el.__aepLastTop : top;
            el.__aepLastTop = top;
            const delta = top - last;
            if (Math.abs(delta) < 4) return;
            const barH = this._aepBarH || 44;
            if (Date.now() - (this._barSwitchAt || 0) < 260 && Math.abs(delta) <= barH + 40) return;
            const TURN_AT = 12;
            if (delta > 0) {
                const atBottom = scrollY - top <= 48;
                if (atBottom || top >= TURN_AT) this.setBarsHidden(true);
                return;
            }
            if (top < TURN_AT) this.setBarsHidden(false);
        },
        setBarsHidden(v) {
            const next = !!v;
            if (this.barsHidden === next) {
                this.$emit('bars-hidden', next);
                return;
            }
            const now = Date.now();
            if (this._barSwitchAt && now - this._barSwitchAt < 320) return;
            this.barsHidden = next;
            this._barSwitchAt = now;
            this.$emit('bars-hidden', next);
        },
        /** 顶栏 / 附属信息栏的真实高度写进 CSS 变量，收起时按它精确上移（否则会留一条细线） */
        measureBarHeight() {
            const bar = this.$el && this.$el.querySelector ? this.$el.querySelector('.aep-bar') : null;
            if (bar) {
                const h = bar.offsetHeight;
                if (h > 0 && this._aepBarH !== h) {
                    this._aepBarH = h;
                    this.$el.style.setProperty('--aep-bar-h', `${h}px`);
                }
            }
            /* v1.4.1.16（需求）：模块区收起 / 展开会改高度，每次更新都重新量一次 */
            const meta = this.$el && this.$el.querySelector ? this.$el.querySelector('.aep-meta') : null;
            if (meta) {
                const mh = meta.offsetHeight;
                if (mh > 0 && this._aepMetaH !== mh) {
                    this._aepMetaH = mh;
                    this.$el.style.setProperty('--aep-meta-h', `${mh}px`);
                }
            }
        },
        flushOnLeave() {
            this.flushMeta();
        },
        resetAll() {
            this.form = {
                title: '',
                excerpt: '',
                note: '',
                coverFileId: '',
                coverName: '',
                folderId: '',
                status: 'draft',
                done: false,
                mood: '',
                moodName: '',
                weather: '',
                weatherName: '',
                markerName: '',
                /* v1.4.1.4：位置 */
                location: '',
                /* v1.4.1.1：截止时间（毫秒时间戳，0 = 不设截止） */
                dueAt: 0,
                /* v1.4.3：重复（0 / '' = 不重复） */
                repeatEvery: 0,
                repeatUnit: 'week',
            };
            this.tabs = [];
            this.activeTab = 0;
            this.editorNote = null;
            this.tags = [];
            this.version = 1;
            this.articleUpdatedAt = 0;
            this.articlePublishedAt = 0;
            this.wordCount = 0;
            this.todoTotal = 0;
            this.todoDone = 0;
            this.repeatNextAt = 0;
            this.repeatDlg = { open: false, every: 0, unit: '', loading: false, list: [] };
        },
        async load() {
            if (!this.articleId) return;
            this.loading = true;
            /* v1.4.1：换到另一篇时把「已删除」标记复位，否则新的一篇永远存不上 */
            this.closedByDelete = false;
            // 换文档回到顶部语义：顶栏先露出来
            this.setBarsHidden(false);
            try {
                const id = this.articleId;
                const a = await fetchArticle(id);
                // 请求在飞的时候用户又切了另一篇 —— 丢掉这次结果，避免把旧内容灌进新页
                if (this.articleId !== id) return;
                this.form = {
                    title: String(a?.title || ''),
                    excerpt: String(a?.excerpt || ''),
                    note: String(a?.note || ''),
                    coverFileId: String(a?.coverFileId || ''),
                    coverName: String(a?.coverName || ''),
                    folderId: String(a?.folderId || ''),
                    status: String(a?.status || 'draft'),
                    done: !!a?.done,
                    // v1.4.1.1：待办标题栏字段（文章不用，但一并带上不影响）
                    mood: String(a?.mood || ''),
                    moodName: String(a?.moodName || ''),
                    weather: String(a?.weather || ''),
                    weatherName: String(a?.weatherName || ''),
                    markerName: String(a?.markerName || ''),
                    /* v1.4.1.4：位置（后端从 locations 字典解析出名称） */
                    location: String(a?.location || ''),
                    // v1.4.1.1：截止时间（0 = 不设截止）
                    dueAt: Number(a?.dueAt) || 0,
                    /* v1.4.3：重复设置 —— 单位缺省给 week，用户开到「每 1 周」才有落点 */
                    repeatEvery: Math.max(0, Number(a?.repeatEvery) || 0),
                    repeatUnit: String(a?.repeatUnit || 'week') || 'week',
                };
                this.version = Number(a?.version) || 1;
                this.articleUpdatedAt = Number(a?.updatedAt) || 0;
                this.articlePublishedAt = Number(a?.publishedAt) || Number(a?.createdAt) || 0;
                this.wordCount = Number(a?.wordCount) || 0;
                this.todoTotal = Number(a?.todoTotal) || 0;
                this.todoDone = Number(a?.todoDone) || 0;
                /* v1.4.3：下次出现时间由服务端给（0 = 没配重复） */
                this.repeatNextAt = Number(a?.repeatNextAt) || 0;
                this.tabs = (Array.isArray(a?.tabs) ? a.tabs : []).map((t, i) => ({
                    id: String(t.id || ''),
                    title: String(t.title || `页签 ${i + 1}`),
                    content: String(t.content || ''),
                }));
                if (!this.tabs.length) this.tabs = [{ id: '', title: this.$t('article.defaultTab'), content: '' }];
                this.tags = Array.isArray(a?.tags) ? a.tags.slice() : [];
                this.activeTab = 0;
                this.mountEditor();
                this.dirty = false;
                this.editorDirty = false;
                // v1.4.2.1：把状态交给页面顶栏（发布 / 取消发布按钮的文案与图标）
                this.$emit('state', { status: this.form.status, title: this.form.title });
            } catch (e) {
                ElMessage.error(articleError(e).message || this.$t('article.loadFail'));
                this.resetAll();
            } finally {
                this.loading = false;
            }
        },
        /**
         * 挂载 / 重挂编辑器。
         * 每次都换一个新对象：编辑器 watch note 的引用，只有换了对象才会重新灌正文。
         * 用 seq 兜住「切到内容相同的另一个页签」这种情况（对象不同也一定会重灌）。
         */
        mountEditor() {
            const t = this.tabs[this.activeTab] || { title: '', content: '' };
            tabSeq += 1;
            /*
             * v1.4.1.1（需求）：待办编辑区改成与笔记一样 —— 标题由编辑器自己渲染
             * （工具栏下一行），所以这里把文章标题传进去，而不是页签名。
             * 文章仍走 hideHead，标题留在上方模块区，行为不变。
             */
            /*
             * v1.4.2.1（需求：文章编辑页直接复刻待办编辑页）
             * 原来文章走 hideHead，标题留在上方模块区，心情 / 天气 / 标记 / 位置一律留空；
             * 现在两端完全一致：这些字段都由编辑器那一行读写，落库仍然是 articles 表。
             */
            this.editorNote = {
                id: this.articleId,
                title: String(this.form.title || ''),
                content: String(t.content || ''),
                version: this.version,
                updatedAt: this.articleUpdatedAt,
                mood: String(this.form.mood || ''),
                moodName: String(this.form.moodName || ''),
                weather: String(this.form.weather || ''),
                weatherName: String(this.form.weatherName || ''),
                markerName: String(this.form.markerName || ''),
                /* v1.4.1.4：位置（与记事同一套 locations 字典） */
                location: String(this.form.location || ''),
                seq: tabSeq,
            };
        },
        /** 把编辑器里最新的正文收进当前页签（切页签 / 保存前都要先做） */
        captureActiveTab() {
            const ed = this.$refs.editor;
            if (!ed || typeof ed.currentMd !== 'function') return;
            const md = ed.currentMd();
            const t = this.tabs[this.activeTab];
            if (t) t.content = md;
        },
        switchTab(i) {
            if (i === this.activeTab || i < 0 || i >= this.tabs.length) return;
            this.captureActiveTab();
            // 编辑器还有排队的自动保存：清掉，避免它拿新页签的正文去写旧页签
            const ed = this.$refs.editor;
            if (ed && ed.saveTimer) {
                clearTimeout(ed.saveTimer);
                ed.saveTimer = null;
            }
            this.activeTab = i;
            this.mountEditor();
        },
        /* ── v1.4.1：页签点按 / 长按菜单 ───────────────────── */
        onTabClick(i) {
            // 长按刚弹过菜单，这一下 click 是手指抬起带出来的，不要再切页
            if (this.pressFired) {
                this.pressFired = false;
                return;
            }
            // v1.4.3：刚拖完排序那一下 click 同样要挡掉
            if (this.suppressTabClick) {
                this.suppressTabClick = false;
                return;
            }
            this.switchTab(i);
        },
        onTabPressStart(i, e) {
            if (!this.isMobile) return;
            const t = (e.touches && e.touches[0]) || null;
            this.pressStart = { x: t ? t.clientX : 0, y: t ? t.clientY : 0 };
            this.pressFired = false;
            clearTimeout(this.pressTimer);
            this.pressTimer = setTimeout(() => {
                this.pressFired = true;
                this.openTabMenu(i);
            }, 520);
        },
        onTabPressMove(e) {
            if (!this.pressTimer) return;
            const t = (e.touches && e.touches[0]) || null;
            if (!t) return;
            // 手指在滑动（想滚动页签栏）就取消长按
            if (Math.abs(t.clientX - this.pressStart.x) > 10 || Math.abs(t.clientY - this.pressStart.y) > 10) {
                this.onTabPressEnd();
            }
        },
        onTabPressEnd(i, ev) {
            clearTimeout(this.pressTimer);
            this.pressTimer = null;
            /*
             * v1.4.2（需求：移动端双击页签名改名）
             *
             * 桌面端靠 span 上的 @dblclick。触屏不会稳定地派发 dblclick ——
             * 有的浏览器直接吞掉，有的把双击当成「双击缩放」，表现出来就是
             * 「双击没反应」甚至「页面像是刷新了一下」（第二次 tap 触发了合成 click，
             * 又把当前页签重新加载了一遍）。
             * 这里自己做双击判定：同一条页签 320ms 内第二次抬手 → 进入改名，
             * 并阻止这一次的默认行为，合成 click 与双击缩放都不会发生。
             */
            if (!this.isMobile) return;
            /* onTabPressMove 取消长按时也会调进来，那时没有 index，不需要做双击判定 */
            if (typeof i !== 'number') return;
            if (this.pressFired) {
                this._lastTapAt = 0;
                this._lastTapIndex = -1;
                return;
            }
            const now = Date.now();
            if (this._lastTapIndex === i && now - (this._lastTapAt || 0) < 320) {
                if (ev && ev.cancelable) ev.preventDefault();
                this._lastTapAt = 0;
                this._lastTapIndex = -1;
                this.startRename(i);
                return;
            }
            this._lastTapAt = now;
            this._lastTapIndex = i;
        },
        openTabMenu(i) {
            if (i < 0 || i >= this.tabs.length) return;
            if (this.editingTab === i) return;
            this.tabMenu = { open: true, index: i };
        },
        closeTabMenu() {
            this.tabMenu = { open: false, index: -1 };
        },
        menuRenameTab() {
            const i = this.tabMenu.index;
            this.closeTabMenu();
            if (i >= 0) this.startRename(i);
        },
        async menuDeleteTab() {
            const i = this.tabMenu.index;
            this.closeTabMenu();
            if (i > 0) await this.removeTab(i, true);
        },
        addTab() {
            if (this.tabs.length >= 30) {
                ElMessage.warning(this.$t('article.tabLimit'));
                return;
            }
            this.captureActiveTab();
            this.tabs.push({ id: '', title: this.$t('article.newTabName', { n: this.tabs.length + 1 }), content: '' });
            this.activeTab = this.tabs.length - 1;
            this.mountEditor();
            this.dirty = true;
            this.markDirty();
        },
        async removeTab(i, skipConfirm) {
            if (this.tabs.length <= 1) {
                ElMessage.warning(this.$t('article.keepOneTab'));
                return;
            }
            // 移动端长按菜单已经确认过一次，这里不再弹第二个框
            if (!skipConfirm) {
                try {
                    await ElMessageBox.confirm(
                        this.$t('article.deleteTabTip', { name: this.tabs[i]?.title || '' }),
                        this.$t('article.deleteTab'),
                        { type: 'warning', confirmButtonText: this.$t('common.confirm'), cancelButtonText: this.$t('common.cancel') },
                    );
                } catch (e) {
                    return;
                }
            }
            this.captureActiveTab();
            this.tabs.splice(i, 1);
            if (this.activeTab >= this.tabs.length) this.activeTab = this.tabs.length - 1;
            else if (i < this.activeTab) this.activeTab -= 1;
            this.mountEditor();
            this.markDirty();
            await this.saveTabsNow();
        },
        startRename(i) {
            this.editingTab = i;
            this.tabDraft = this.tabs[i]?.title || '';
            this.$nextTick(() => {
                const el = Array.isArray(this.$refs.tabInput) ? this.$refs.tabInput[0] : this.$refs.tabInput;
                el?.focus?.();
                el?.select?.();
            });
        },
        finishRename(i) {
            if (this.editingTab !== i) return;
            const name = String(this.tabDraft || '').trim();
            if (name && name !== this.tabs[i].title) {
                this.tabs[i].title = name.slice(0, 40);
                this.markDirty();
                this.saveTabsNow();
            }
            this.editingTab = -1;
        },
        /* ── v1.4.3：页签长按拖动排序（正文页签固定第一位，不参与） ────── */
        /**
         * 按下先不开拖：等 340ms 没移动才算「长按」。
         * 一按下就开拖的话，普通点击会被吃掉，点页签切页会变成有时管用有时不管用。
         */
        onTabMouseDown(i, e) {
            if (this.isMobile) return;
            if (e && e.button !== 0) return;
            /* 第一个页签是正文，永远是第一篇；改名中的页签里是 input，不抢它的点选 */
            if (i <= 0 || i >= this.tabs.length) return;
            if (this.editingTab === i) return;
            this.cancelTabDrag();
            this.dragTab = { index: i, from: i, to: i, active: false, startY: e ? e.clientY : 0 };
            this.tabDragTimer = setTimeout(() => {
                this.tabDragTimer = null;
                if (this.dragTab.index !== i) return;
                this.dragTab.active = true;
            }, 340);
            window.addEventListener('mousemove', this.onTabDragMove);
            window.addEventListener('mouseup', this.onTabDragEnd);
        },
        onTabDragMove(e) {
            const d = this.dragTab;
            if (!d || d.index < 0) return;
            if (!d.active) {
                // 还没到长按时长就在移动 → 用户想滚动 / 只是手抖，取消这次长按
                if (Math.abs(e.clientY - d.startY) > 6) this.cancelTabDrag();
                return;
            }
            // 拖拽期间别让浏览器把指针解释成「选中文字」，否则整页会泛蓝
            if (e.cancelable) e.preventDefault();
            const list = this.$refs.tabsList;
            if (!list) return;
            const nodes = Array.from(list.querySelectorAll('[data-tab-index]'));
            let best = d.to;
            let bestDist = Infinity;
            for (const n of nodes) {
                const idx = Number(n.dataset.tabIndex);
                /* 落点不能是正文前面 —— 正文永远第一 */
                if (!(idx > 0)) continue;
                const r = n.getBoundingClientRect();
                const dist = Math.abs(e.clientY - (r.top + r.height / 2));
                if (dist < bestDist) {
                    bestDist = dist;
                    best = idx;
                }
            }
            if (best !== d.to) d.to = best;
        },
        async onTabDragEnd() {
            const d = this.dragTab;
            this.cancelTabDrag();
            if (!d || !d.active || d.index < 0) return;
            if (d.to === d.index) return;
            /*
             * 刚拖完松手会带一发 click（点在起手那一页上）。
             * 用一个短命标记挡掉它 —— 不能用 pressFired，因为拖动结束时鼠标未必
             * 还停在原来那一页上，click 可能落到父容器上，标记就永远清不掉。
             */
            this.suppressTabClick = true;
            setTimeout(() => {
                this.suppressTabClick = false;
            }, 260);
            this.reorderTab(d.index, d.to);
            await this.saveTabsNow();
        },
        /** 只清状态与监听，不动页签顺序 */
        cancelTabDrag() {
            if (this.tabDragTimer) {
                clearTimeout(this.tabDragTimer);
                this.tabDragTimer = null;
            }
            window.removeEventListener('mousemove', this.onTabDragMove);
            window.removeEventListener('mouseup', this.onTabDragEnd);
            this.dragTab = { index: -1, from: -1, to: -1, active: false, startY: 0 };
        },
        /**
         * 把第 from 页挪到第 to 位。
         * 先把编辑器里的正文收进当前页签，再整表重排；当前页跟着它那一篇走，
         * 不能停在原来的下标上 —— 否则挪完正文会跳到别的页签。
         */
        reorderTab(from, to) {
            if (from <= 0 || to <= 0 || from >= this.tabs.length) return;
            const cur = this.tabs[this.activeTab];
            this.captureActiveTab();
            const arr = this.tabs.slice();
            const [moved] = arr.splice(from, 1);
            arr.splice(Math.min(to, arr.length), 0, moved);
            this.tabs = arr;
            const ai = arr.indexOf(cur);
            if (ai >= 0 && ai !== this.activeTab) {
                this.activeTab = ai;
                this.mountEditor();
            }
            this.markDirty();
        },
        /* ── 保存 ───────────────────────────────────────────── */
        markDirty() {
            this.dirty = true;
            this.scheduleMeta();
        },
        onMetaInput() {
            this.dirty = true;
            this.scheduleMeta();
        },
        /* ── v1.4.3：待办「重复」 ───────────────────────────── */
        /** 本地时间 → `YYYY-MM-DD HH:mm`（不引第三方库，这里只用到这一种粒度） */
        fmtMinute(ts) {
            const n = Number(ts) || 0;
            if (!n) return '';
            const d = new Date(n);
            const p = (v) => String(v).padStart(2, '0');
            return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
        },
        /** 历史弹窗里的一行：优先显示这一期的「到点时间」，没有就用创建时间 */
        fmtRepeatDate(it) {
            const n = Number(it?.dueAt) || Number(it?.createdAt) || 0;
            if (!n) return '';
            const d = new Date(n);
            const p = (v) => String(v).padStart(2, '0');
            return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
        },
        repeatUnitLabel(unit) {
            const hit = this.repeatUnits.find((u) => u.value === unit);
            return hit ? hit.label : String(unit || '');
        },
        /**
         * 数值 / 单位改动：
         *   · 重复是「开关级」设置，不等 800ms 防抖，立刻落库一次；
         *   · 落库后再取回 repeatNextAt —— 月 / 季 / 年按自然月算，只有服务端知道准确日期，
         *     前端自己加天数一定对不上（比如 1 月 31 日 + 1 个月该是 2 月 28 日）。
         */
        async onRepeatChange() {
            if (!this.form.repeatEvery) this.form.repeatEvery = 0;
            if (this.form.repeatEvery && !this.form.repeatUnit) this.form.repeatUnit = 'week';
            this.markDirty();
            const ok = await this.flushMeta();
            if (!ok) return;
            await this.syncRepeatNextAt();
        },
        async syncRepeatNextAt() {
            if (!this.articleId) return;
            const id = this.articleId;
            try {
                const a = await fetchArticle(id);
                /* 请求在飞时切了篇：这次结果丢掉 */
                if (this.articleId !== id) return;
                this.repeatNextAt = Number(a?.repeatNextAt) || 0;
            } catch (e) {
                /* 拿不到就先不显示「下次出现」，不影响重复设置本身 */
            }
        },
        async openRepeatHistory() {
            if (!this.articleId) return;
            if (!this.form.repeatEvery) {
                ElMessage.warning(this.$t('article.repeatTip'));
                return;
            }
            // 先把当前改动落库，否则「刚设成每 2 周就点历史」会看到上一套周期的记录
            if (this.dirty) {
                const ok = await this.flushMeta();
                if (!ok) return;
            }
            this.repeatDlg = {
                open: true,
                every: this.form.repeatEvery,
                unit: this.form.repeatUnit,
                loading: true,
                list: [],
            };
            const id = this.articleId;
            try {
                const r = await fetchArticleRepeatHistory(id);
                if (this.articleId !== id) return;
                this.repeatDlg.every = Number(r?.repeatEvery) || this.repeatDlg.every;
                this.repeatDlg.unit = String(r?.repeatUnit || this.repeatDlg.unit);
                this.repeatDlg.list = Array.isArray(r?.list) ? r.list : [];
                if (r?.nextAt) this.repeatNextAt = Number(r.nextAt) || this.repeatNextAt;
            } catch (e) {
                this.repeatDlg.open = false;
                ElMessage.error(articleError(e).message || this.$t('article.loadFail'));
            } finally {
                this.repeatDlg.loading = false;
            }
        },
        scheduleMeta() {
            if (this.metaTimer) clearTimeout(this.metaTimer);
            this.metaTimer = setTimeout(() => this.flushMeta(), 800);
        },
        async flushMeta() {
            if (this.metaTimer) {
                clearTimeout(this.metaTimer);
                this.metaTimer = null;
            }
            if (!this.articleId || !this.dirty || this.closedByDelete) return true;
            const metaId = this.articleId;
            /*
             * v1.4.1：与页签保存排同一条队列。
             * 元信息（0.8s 防抖）与正文自动保存（1.5s）各有各的定时器，
             * 两个定时器撞在一起就会同时拿同一个 version 发两笔请求，必有一笔 409。
             * 排队后第二笔等第一笔回来、带着新版本号再发，从源头避免自相残杀。
             */
            const prev = this.tabSaveLock || Promise.resolve();
            let release;
            this.tabSaveLock = new Promise((r) => (release = r));
            try {
                await prev.catch(() => {});
                if (!this.dirty || this.closedByDelete || this.articleId !== metaId) return true;
                const payload = {
                    title: this.form.title,
                    excerpt: this.form.excerpt,
                    note: this.form.note,
                    coverFileId: this.form.coverFileId,
                    folderId: this.form.folderId,
                    status: this.form.status,
                    version: this.version,
                };
                /* v1.4.1.1：待办标题栏的心情 / 天气 / 标记也走这一笔保存 */
                if (this.type === 'todo') {
                    payload.mood = this.form.mood;
                    payload.moodName = this.form.moodName;
                    payload.weather = this.form.weather;
                    payload.weatherName = this.form.weatherName;
                    payload.markerName = this.form.markerName;
                    /* v1.4.1.4：待办的位置 */
                    payload.location = this.form.location;
                    payload.dueAt = this.form.dueAt;
                    /*
                     * v1.4.3：重复设置。每次都带上 —— 关掉重复时要靠 repeatEvery=0 让服务端
                     * 顺手把 repeatNextAt 指针清空，否则下次打开还会显示「下次出现」。
                     */
                    payload.repeatEvery = Math.max(0, Number(this.form.repeatEvery) || 0);
                    payload.repeatUnit = payload.repeatEvery ? this.form.repeatUnit : '';
                }
                try {
                    const r = await updateArticle(metaId, payload);
                    if (this.articleId !== metaId) return true; // 期间切了文章，不回写状态
                    this.version = Number(r?.version) || this.version;
                    this.dirty = false;
                    this.$emit('changed');
                    this.$emit('saved', { id: this.articleId, title: this.form.title });
                    return true;
                } catch (e) {
                    const err = articleError(e);
                    if (err.conflict) {
                        // 外部（另一标签页 / 另一端）改过：取最新版本重试一次，不打断用户
                        try {
                            const a = await fetchArticle(metaId);
                            this.version = Number(a?.version) || this.version;
                            const r2 = await updateArticle(metaId, { ...payload, version: this.version });
                            this.version = Number(r2?.version) || this.version;
                            this.dirty = false;
                            this.$emit('changed');
                            return true;
                        } catch (e2) {
                            ElMessage.error(articleError(e2).message || this.$t('article.saveFail'));
                            return false;
                        }
                    }
                    ElMessage.error(err.message || this.$t('article.saveFail'));
                    return false;
                }
            } finally {
                release();
            }
        },
        /**
         * v1.4.1：页签保存的唯一入口 —— 串行 + 冲突重试。
         *
         * 之前「保存有时无效」的三个根因都在这里：
         *   1. 编辑器自动保存与手动保存各发一笔、同一个 version → 后到的那笔 409，
         *      而 409 的错误被 catch 掉只弹个 toast，正文其实没落库；
         *   2. 冲突后没有重试，用户刷新就回到旧版本；
         *   3. 保存按钮不看结果，失败了照样弹「已保存」。
         * 现在：所有页签保存排进同一条队列，冲突时取最新版本再提交一次，
         * 失败如实返回 false，由调用方决定要不要报错。
         */
        async persistTabs() {
            if (this.closedByDelete) return null;
            const prev = this.tabSaveLock || Promise.resolve();
            let release;
            this.tabSaveLock = new Promise((r) => (release = r));
            try {
                await prev.catch(() => {});
                const tabId = this.articleId;
                if (!tabId || this.closedByDelete) return null;
                this.captureActiveTab();
                const built = () =>
                    this.tabs.map((t) => ({ id: t.id || '', title: t.title || '', content: String(t.content || '') }));
                const put = async () => {
                    const r = await saveArticleTabs(tabId, { tabs: built(), version: this.version });
                    // 请求在飞时切到了另一篇：结果丢掉，别把旧编号的页签回填到新文章
                    if (this.articleId === tabId) this.applyTabsFromServer(r);
                    return r;
                };
                try {
                    return await put();
                } catch (e) {
                    const err = articleError(e);
                    if (!err.conflict) throw err;
                    // 取服务端最新版本号后重试一次：正文以本地为准（用户正在编辑的就是它）
                    try {
                        const a = await fetchArticle(tabId);
                        this.version = Number(a?.version) || this.version;
                    } catch (e2) {
                        /* 拿不到版本就按原版本再试一次 */
                    }
                    return await put();
                }
            } finally {
                release();
            }
        },
        /** 保存页签（正文 + 顺序 + 页签名）；quiet = 由 saveAll 统一提示，不各自弹 toast */
        async saveTabsNow(quiet = false) {
            if (!this.articleId) return false;
            try {
                await this.persistTabs();
                return true;
            } catch (e) {
                if (!quiet) ElMessage.error(articleError(e).message || this.$t('article.saveFail'));
                return false;
            }
        },
        /** 服务端回来的页签：只回填 id 与统计，不碰编辑器里正在编辑的正文 */
        applyTabsFromServer(r) {
            this.version = Number(r?.version) || this.version;
            this.wordCount = Number(r?.wordCount) || this.wordCount;
            this.todoTotal = Number(r?.todoTotal) || 0;
            this.todoDone = Number(r?.todoDone) || 0;
            const rows = Array.isArray(r?.tabs) ? r.tabs : [];
            if (rows.length === this.tabs.length) {
                this.tabs = rows.map((t, i) => ({
                    id: String(t.id || ''),
                    title: String(t.title || this.tabs[i]?.title || ''),
                    content: i === this.activeTab ? String(this.tabs[i]?.content ?? '') : String(t.content || ''),
                }));
            } else {
                this.tabs = rows.map((t) => ({ id: String(t.id || ''), title: String(t.title || ''), content: String(t.content || '') }));
                if (this.activeTab >= this.tabs.length) this.activeTab = 0;
            }
            this.$emit('changed');
        },
        async saveAll() {
            if (this.saving) return;
            this.saving = true;
            try {
                /*
                 * v1.4.1（保存无效的修复）：
                 *   1. 先掐掉还挂着的两处防抖（元信息 0.8s / 编辑器 1.5s）——
                 *      否则它们会在手动保存之后又发一笔旧版本号的请求；
                 *   2. 编辑器正在保存时等它落地，它的回调会把 version 更新到最新；
                 *   3. 两步都拿到明确结果，只有都成功才提示「已保存」。
                 */
                if (this.metaTimer) {
                    clearTimeout(this.metaTimer);
                    this.metaTimer = null;
                }
                const ed = this.$refs.editor;
                if (ed && ed.saveTimer) {
                    clearTimeout(ed.saveTimer);
                    ed.saveTimer = null;
                }
                await this.waitEditorIdle(ed);

                const okMeta = await this.flushMeta();
                const okTabs = await this.saveTabsNow(true);
                if (okMeta && okTabs) {
                    this.editorDirty = false;
                    this.$emit('changed');
                    ElMessage.success(this.$t('article.savedOk'));
                } else {
                    // 明确告诉用户没存上，而不是弹一个「已保存」让他放心去刷新
                    ElMessage.error(this.$t('article.saveFail'));
                }
            } finally {
                this.saving = false;
            }
        },
        /** 等编辑器把在飞的那笔保存跑完（最多 3 秒，避免异常时一直卡住） */
        async waitEditorIdle(ed) {
            if (!ed || !ed.saving) return;
            for (let i = 0; i < 50 && ed.saving; i += 1) {
                await new Promise((r) => setTimeout(r, 60));
            }
        },
        /**
         * v1.4.1：把当前这篇没落库的改动立刻写掉。
         * 页面在「切换到另一篇 / 返回列表 / 换分类」之前调用它 ——
         * 自动保存再快也有 0.8~1.5s 的空窗，正好在这时切走就会丢最后一笔。
         */
        async flushNow() {
            if (!this.articleId || this.closedByDelete) return;
            if (this.metaTimer) {
                clearTimeout(this.metaTimer);
                this.metaTimer = null;
            }
            const ed = this.$refs.editor;
            if (ed && ed.saveTimer) {
                clearTimeout(ed.saveTimer);
                ed.saveTimer = null;
            }
            await this.waitEditorIdle(ed);
            this.captureActiveTab();
            await this.flushMeta();
            await this.saveTabsNow(true);
        },
        onEditorSaved() {
            this.editorDirty = false;
            this.$emit('changed');
            // v1.4.2.1：标题可能在编辑器标题行里改过，顶栏 tooltip 跟着更新
            this.$emit('state', { status: this.form.status, title: this.form.title });
        },
        onEditorDirty(v) {
            this.editorDirty = !!v;
        },
        /* ── 其它模块 ───────────────────────────────────────── */
        async togglePublish() {
            const next = this.form.status === 'published' ? 'draft' : 'published';
            this.form.status = next;
            this.dirty = true;
            const ok = await this.flushMeta();
            // v1.4.1：失败就别报「已发布」，否则用户以为上线了，刷新还是草稿
            if (!ok) return;
            // v1.4.2.1：通知页面顶栏把「发布 / 取消发布」按钮文案换过来
            this.$emit('state', { status: this.form.status, title: this.form.title });
            ElMessage.success(next === 'published' ? this.$t('article.published') : this.$t('article.unpublished'));
        },
        async remove() {
            try {
                await ElMessageBox.confirm(
                    this.$t('article.deleteTip', { title: this.form.title || this.$t('article.untitled') }),
                    this.$t('article.delete'),
                    { type: 'warning', confirmButtonText: this.$t('common.confirm'), cancelButtonText: this.$t('common.cancel') },
                );
            } catch (e) {
                return;
            }
            try {
                await deleteArticle(this.articleId);
                this.closedByDelete = true;
                ElMessage.success(this.$t('article.deleted'));
                this.$emit('changed');
                this.$emit('close');
            } catch (e) {
                ElMessage.error(articleError(e).message || this.$t('article.saveFail'));
            }
        },
        onCoverPicked(files) {
            const list = Array.isArray(files) ? files : [];
            const f = list[0];
            if (!f) return;
            this.form.coverFileId = String(f.id || f.fileId || '');
            this.form.coverName = String(f.name || '');
            this.dirty = true;
            this.flushMeta();
        },
        clearCover() {
            this.form.coverFileId = '';
            this.form.coverName = '';
            this.dirty = true;
            this.flushMeta();
        },
        async commitTag() {
            const name = String(this.tagInput || '').trim().replace(/^#+/, '').slice(0, 20);
            this.tagInput = '';
            if (!name) return;
            if (this.tags.includes(name)) return;
            if (this.tags.length >= 20) return;
            this.tags.push(name);
            await this.saveTags();
        },
        pickTag(name) {
            this.tagInput = '';
            if (!name || this.tags.includes(name)) return;
            this.tags.push(name);
            this.saveTags();
        },
        removeTag(i) {
            this.tags.splice(i, 1);
            this.saveTags();
        },
        async saveTags() {
            if (!this.articleId) return;
            try {
                const r = await saveArticleTags(this.articleId, this.tags.slice());
                this.tags = Array.isArray(r?.tags) ? r.tags : this.tags;
                this.$emit('changed');
            } catch (e) {
                ElMessage.error(articleError(e).message || this.$t('article.saveFail'));
            }
        },
        async loadTagCandidates() {
            try {
                const r = await fetchArticleTagCandidates(this.type);
                this.tagCandidates = Array.isArray(r) ? r : [];
            } catch (e) {
                this.tagCandidates = [];
            }
        },
    },
};
</script>

<style scoped>
.aep-root {
    display: flex;
    /* 全站后台有若干处 text-align: center 的继承，这里显式归左，避免列表文字居中 */
    text-align: left;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--el-bg-color);
}
.aep-bar {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 7px 12px;
    border-bottom: 1px solid var(--el-border-color-lighter);
    /* v1.4.1（需求）：移动端上滚收起顶栏，动画与记事页顶栏保持一致 */
    transition: margin-top 0.18s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.14s linear;
}
.aep-root.is-bar-hidden .aep-bar {
    margin-top: calc(-1 * var(--aep-bar-h, 44px) - 1px);
    opacity: 0;
    pointer-events: none;
}
.aep-back {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 28px;
    padding: 0 8px 0 4px;
    border: none;
    border-radius: 7px;
    background: transparent;
    color: var(--el-text-color-regular);
    font-size: 12.5px;
    cursor: pointer;
}
.aep-back:hover {
    background: var(--el-fill-color);
    color: var(--el-color-primary);
}
.aep-bar-title {
    font-size: 13px;
    font-weight: 700;
    color: var(--el-text-color-primary);
}
.aep-state {
    font-size: 11.5px;
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--el-fill-color-light);
    color: var(--el-text-color-secondary);
}
.aep-state.is-dirty {
    background: var(--el-color-warning-light-9);
    color: var(--el-color-warning);
}
.aep-state.is-saved {
    background: var(--el-color-success-light-9);
    color: var(--el-color-success);
}
.aep-bar-stats {
    display: flex;
    gap: 10px;
    font-size: 11.5px;
    color: var(--el-text-color-placeholder);
}
.aep-bar-actions {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 5px;
}
.aep-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 28px;
    padding: 0 10px;
    border: 1px solid var(--el-border-color);
    border-radius: 7px;
    background: var(--el-bg-color);
    color: var(--el-text-color-regular);
    font-size: 12px;
    cursor: pointer;
}
.aep-btn:hover {
    border-color: var(--el-color-primary);
    color: var(--el-color-primary);
}
.aep-btn.is-danger:hover {
    border-color: var(--el-color-danger);
    color: var(--el-color-danger);
}
.aep-loading {
    flex: 1 1 auto;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    color: var(--el-text-color-secondary);
    font-size: 13px;
}
.aep-meta {
    flex: 0 0 auto;
    padding: 8px 14px 10px;
    border-bottom: 1px solid var(--el-border-color-lighter);
    background: var(--el-bg-color);
    /* v1.4.1.16（需求）：上滚时与顶栏一起收起，动画口径保持一致 */
    transition: margin-top 0.18s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.14s linear;
}
/*
 * v1.4.1.16（需求：上滚时把附属信息栏及所有内容区一起隐藏）
 * ---------------------------------------------------------------------------
 * 上一版只收起了 .aep-bar（「编辑待办」栏），模块区仍占着几十像素，
 * 正文能看到的行数没变。这里把整个 .aep-meta（标题行 + 摘要 / 备注 / 封面 /
 * 分类 / 标签等全部内容区）一起向上收掉，回滚时再展开。
 * 高度由 measureBarHeight 实测写进 --aep-meta-h，收起后不会留一条细线。
 */
.aep-root.is-bar-hidden .aep-meta {
    margin-top: calc(-1 * var(--aep-meta-h, 44px));
    opacity: 0;
    pointer-events: none;
}
.aep-meta.is-collapsed {
    padding-bottom: 4px;
}
.aep-meta-head {
    display: flex;
    align-items: center;
    gap: 10px;
}
.aep-meta-toggle {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    border: none;
    background: transparent;
    color: var(--el-text-color-secondary);
    font-size: 11.5px;
    cursor: pointer;
    padding: 2px 0;
}
.aep-meta-toggle:hover {
    color: var(--el-color-primary);
}
.aep-meta-hint {
    margin-left: auto;
    font-size: 11px;
    color: var(--el-text-color-placeholder);
}
/* v1.4.1.1（需求）：待办截止时间 —— 放在模块标题行，收起模块也看得见 */
.aep-due {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}
.aep-due-icon {
    font-size: 11px;
    color: var(--el-text-color-placeholder);
}
/*
 * v1.4.2.1（修复：v1.4.2 里设的 156px 没有生效）
 *
 * 原因是选择器写法：`.aep-due-picker` 挂在 el-date-picker 这个「透传组件」上，
 * 而 Vue 的 scoped 作用域属性（data-v-xxx）不会落到这类组件的根元素上，
 * 于是 `.aep-due-picker[data-v-xxx]` 永远匹配不到 —— 宽度一直沿用
 * Element Plus 的 `--el-date-editor-width: 220px`。
 * （同一个坑 RegEntryPage 的时间单元格也踩过，见那边的注释。）
 *
 * 改法：从本组件自己的原生容器 .aep-due 往下 :deep() 穿透，
 * 这样选择器里始终有一个本组件的节点带 data-v，规则才真正落地。
 */
.aep-due :deep(.el-date-editor.el-input) {
    /*
     * 宽度按「2026-11-29 18:40」+ 日历图标实测收紧（格式已去掉秒）：
     * 156px 刚好放得下日期、时间与图标，不留半截空位。
     */
    width: 156px;
    min-width: 0;
}
.aep-due :deep(.el-input__wrapper) {
    box-shadow: none;
    background: var(--el-fill-color-light);
}
.aep-due :deep(.el-input__inner) {
    font-size: 12px;
}
.aep-due-left {
    flex: 0 0 auto;
    padding: 0 7px;
    height: 20px;
    line-height: 20px;
    border-radius: 5px;
    background: var(--el-fill-color-light);
    color: var(--el-text-color-secondary);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}
.aep-due.is-urgent .aep-due-left {
    background: var(--el-color-warning-light-9);
    color: var(--el-color-warning);
}
.aep-due.is-overdue .aep-due-left {
    background: var(--el-color-danger-light-9);
    color: var(--el-color-danger);
}
.aep-meta-body {
    margin-top: 6px;
}
.aep-title {
    width: 100%;
    box-sizing: border-box;
    height: 40px;
    padding: 0 12px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 9px;
    background: var(--el-fill-color-blank);
    color: var(--el-text-color-primary);
    font-size: 17px;
    font-weight: 700;
    outline: none;
}
.aep-title:focus {
    border-color: var(--el-color-primary);
}
.aep-more-fields {
    margin-top: 8px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 26px;
    padding: 0 10px;
    border: 1px dashed var(--el-border-color);
    border-radius: 7px;
    background: transparent;
    color: var(--el-text-color-secondary);
    font-size: 11.5px;
    cursor: pointer;
}
.aep-more-fields:hover {
    border-color: var(--el-color-primary);
    color: var(--el-color-primary);
}
.aep-grid {
    margin-top: 8px;
    display: grid;
    grid-template-columns: 1fr;
    gap: 8px;
}
.aep-grid-3 {
    grid-template-columns: minmax(200px, 1.1fr) minmax(150px, 0.8fr) minmax(180px, 1fr);
}
.aep-field {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
}
.aep-label {
    font-size: 11.5px;
    color: var(--el-text-color-secondary);
}
.aep-textarea {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 8px;
    padding: 6px 9px;
    background: var(--el-fill-color-blank);
    color: var(--el-text-color-primary);
    font-size: 12.5px;
    line-height: 1.6;
    font-family: inherit;
    resize: vertical;
    outline: none;
}
.aep-textarea:focus {
    border-color: var(--el-color-primary);
}
.aep-select {
    width: 100%;
}
.aep-cover {
    display: flex;
    align-items: center;
    gap: 8px;
}
.aep-cover-box {
    flex: 0 0 auto;
    width: 92px;
    height: 56px;
    border: 1px dashed var(--el-border-color);
    border-radius: 8px;
    background: var(--el-fill-color-lighter);
    color: var(--el-text-color-placeholder);
    overflow: hidden;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
}
.aep-cover-box img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
}
.aep-cover-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    font-size: 14px;
}
.aep-cover-empty i {
    font-style: normal;
    font-size: 10.5px;
}
.aep-cover-actions {
    display: flex;
    flex-direction: column;
    gap: 4px;
}
.aep-mini {
    height: 24px;
    padding: 0 8px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 6px;
    background: var(--el-bg-color);
    color: var(--el-text-color-regular);
    font-size: 11.5px;
    cursor: pointer;
}
.aep-mini:hover {
    border-color: var(--el-color-primary);
    color: var(--el-color-primary);
}
.aep-mini.is-danger:hover {
    border-color: var(--el-color-danger);
    color: var(--el-color-danger);
}
.aep-tags {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
    min-height: 30px;
    padding: 3px 6px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 8px;
    background: var(--el-fill-color-blank);
}
.aep-tag {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 21px;
    padding: 0 6px;
    border-radius: 5px;
    background: var(--el-color-primary-light-9);
    color: var(--el-color-primary);
    font-size: 11.5px;
}
.aep-tag-x {
    border: none;
    background: transparent;
    color: inherit;
    font-size: 9px;
    cursor: pointer;
    padding: 0;
    opacity: 0.7;
}
.aep-tag-input {
    flex: 1 1 80px;
    min-width: 60px;
    border: none;
    outline: none;
    background: transparent;
    font-size: 12px;
    color: var(--el-text-color-primary);
}
.aep-tag-suggest {
    position: absolute;
    z-index: 10;
    margin-top: 2px;
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    padding: 6px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 8px;
    background: var(--el-bg-color-overlay);
    box-shadow: var(--el-box-shadow-light);
}
.aep-tag-sug {
    border: none;
    border-radius: 5px;
    background: var(--el-fill-color-light);
    color: var(--el-text-color-regular);
    font-size: 11.5px;
    padding: 2px 6px;
    cursor: pointer;
}
.aep-tag-sug:hover {
    background: var(--el-color-primary-light-9);
    color: var(--el-color-primary);
}
.aep-work {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
}
.aep-editor {
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
    display: flex;
}
.aep-editor > * {
    flex: 1 1 auto;
    min-width: 0;
}
.aep-tabs {
    position: relative;
    flex: 0 0 128px;
    width: 128px;
    border-left: 1px solid var(--el-border-color-lighter);
    display: flex;
    flex-direction: column;
    min-height: 0;
    background: var(--el-fill-color-lighter);
}
/* v1.4.1：拖动条压在页签栏左边缘，命中区比视觉线宽一些，好抓 */
.aep-tabs-resizer {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: 8px;
    transform: translateX(-4px);
    cursor: col-resize;
    z-index: 3;
}
.aep-tabs-resizer::after {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    left: 2px;
    width: 1px;
    background: transparent;
    transition: background 0.15s;
}
.aep-tabs-resizer:hover::after {
    background: var(--el-color-primary-light-5);
}
.aep-tabs-head {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    /* v1.4.2-2（需求）：桌面端页签栏的「页签」两个字水平居中 */
    justify-content: center;
    gap: 6px;
    padding: 8px 10px 4px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--el-text-color-secondary);
}
.aep-tabs-add {
    margin-left: auto;
    width: 20px;
    height: 20px;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: var(--el-text-color-regular);
    cursor: pointer;
    font-size: 10px;
}
.aep-tabs-add:hover {
    background: var(--el-fill-color);
    color: var(--el-color-primary);
}
.aep-tabs-list {
    flex: 1 1 auto;
    min-height: 0;
    overflow: auto;
    padding: 2px 6px;
    overscroll-behavior: contain;
}
.aep-tab {
    position: relative;
    display: flex;
    align-items: center;
    gap: 4px;
    height: 30px;
    padding: 0 8px;
    margin-bottom: 2px;
    border-radius: 7px;
    color: var(--el-text-color-regular);
    font-size: 12px;
    cursor: pointer;
}
.aep-tab:hover {
    background: var(--el-fill-color);
}
.aep-tab.is-active {
    background: var(--el-bg-color);
    color: var(--el-color-primary);
    font-weight: 600;
    box-shadow: inset 2px 0 0 var(--el-color-primary);
}
.aep-tab-name {
    flex: 1 1 auto;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.aep-tab-input {
    flex: 1 1 auto;
    min-width: 0;
    border: 1px solid var(--el-color-primary);
    border-radius: 4px;
    padding: 1px 4px;
    font-size: 12px;
    outline: none;
    background: var(--el-bg-color);
    color: var(--el-text-color-primary);
}
.aep-tab-x {
    flex: 0 0 auto;
    border: none;
    background: transparent;
    color: var(--el-text-color-placeholder);
    font-size: 9px;
    cursor: pointer;
    opacity: 0;
}
.aep-tab:hover .aep-tab-x {
    opacity: 1;
}
.aep-tab-x:hover {
    color: var(--el-color-danger);
}
/* v1.4.1：排在页签末尾的「新增页签」 */
/* v1.4.1.1（需求）：只留图标，做成与页签同高的方形虚线按钮 */
/* v1.4.2.1（需求）：桌面端这个按钮要落在页签列表后面并水平居中 —— 左右 auto 外边距即可 */
.aep-tab-add-end {
    flex: 0 0 auto;
    justify-content: center;
    gap: 0;
    width: 40px;
    min-width: 40px;
    margin: 6px auto 0;
    padding: 0;
    border: 1px dashed var(--el-border-color);
    background: transparent;
    color: var(--el-text-color-secondary);
    font-size: 12px;
}
.aep-tab-add-end:hover {
    border-color: var(--el-color-primary);
    background: var(--el-color-primary-light-9);
    color: var(--el-color-primary);
}
.aep-tabs-tip {
    flex: 0 0 auto;
    margin: 0;
    padding: 6px 10px 8px;
    font-size: 10.5px;
    line-height: 1.5;
    color: var(--el-text-color-placeholder);
}
/* v1.4.3：拖动排序的提示单独一行，与上一条提示之间不叠行高 */
.aep-tabs-tip-drag {
    padding-top: 0;
    padding-bottom: 8px;
    color: var(--el-color-primary);
    opacity: 0.7;
}
/* v1.4.3（需求：页签长按拖动排序）：拖动中那一页半透明跟随，落点页给一条主色虚线 */
.aep-tab.is-dragging {
    opacity: 0.45;
    cursor: grabbing;
}
.aep-tab.is-drop {
    box-shadow: inset 0 0 0 1px var(--el-color-primary);
    background: var(--el-color-primary-light-9);
}
.aep-tab.is-drop::before {
    content: '';
    position: absolute;
    left: 6px;
    right: 6px;
    top: -2px;
    height: 2px;
    border-radius: 2px;
    background: var(--el-color-primary);
}

/* v1.4.3（需求：待办「重复」）：数值 + 单位 + 查看历史 挤在一行，窄栏自动换行 */
.aep-repeat-row {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
}
.aep-repeat-on {
    font-size: 12px;
    color: var(--el-text-color-regular);
}
.aep-repeat-num {
    width: 84px;
}
.aep-repeat-unit {
    width: 76px;
}
.aep-repeat-hist {
    white-space: nowrap;
}
.aep-repeat-tip {
    margin: 4px 0 0;
    font-size: 10.5px;
    line-height: 1.5;
    color: var(--el-text-color-placeholder);
}
/* 重复历史弹窗 */
.aep-repeat-hist-tip {
    margin: 0 0 8px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
}
.aep-repeat-hist-body {
    max-height: 320px;
    overflow: auto;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 8px;
    padding: 4px 8px;
}
.aep-repeat-hist-empty {
    margin: 0;
    padding: 18px 0;
    text-align: center;
    font-size: 12px;
    color: var(--el-text-color-placeholder);
}
.aep-repeat-hist-item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 2px;
    font-size: 12px;
    border-bottom: 1px solid var(--el-border-color-lighter);
}
.aep-repeat-hist-item:last-child {
    border-bottom: none;
}
.aep-repeat-hist-idx {
    flex: 0 0 auto;
    min-width: 56px;
    color: var(--el-text-color-secondary);
}
.aep-repeat-hist-date {
    flex: 1 1 auto;
    color: var(--el-text-color-primary);
    font-variant-numeric: tabular-nums;
}
.aep-repeat-hist-state {
    flex: 0 0 auto;
    padding: 1px 6px;
    border-radius: 999px;
    font-size: 11px;
    background: var(--el-fill-color);
    color: var(--el-text-color-secondary);
}
.aep-repeat-hist-state.is-done {
    background: var(--el-color-success-light-9);
    color: var(--el-color-success);
}
.aep-empty {
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    color: var(--el-text-color-placeholder);
    font-size: 13px;
}
.aep-empty :deep(svg) {
    font-size: 30px;
    opacity: 0.35;
}

@media (max-width: 900px) {
    .aep-bar {
        flex-wrap: wrap;
        gap: 6px;
        padding: 6px 10px;
    }
    .aep-bar-stats {
        display: none;
    }
    .aep-btn-text {
        display: none;
    }
    .aep-meta {
        padding: 6px 10px 8px;
    }
    /* v1.4.1.1：手机上模块标题行只留「模块 + 截止时间」，提示与剩余徽标让位 */
    .aep-meta-hint {
        display: none;
    }
    .aep-due :deep(.el-date-editor.el-input) {
        width: 148px;
    }
    .aep-due-left {
        padding: 0 5px;
    }
    .aep-grid-3 {
        grid-template-columns: 1fr;
    }
    .aep-work {
        flex-direction: column-reverse;
    }
    .aep-tabs {
        flex: 0 0 auto;
        width: 100%;
        border-left: none;
        border-bottom: 1px solid var(--el-border-color-lighter);
        flex-direction: row;
        align-items: center;
    }
    .aep-tabs-head {
        padding: 4px 8px;
    }
    .aep-tabs-list {
        display: flex;
        gap: 4px;
        overflow-x: auto;
        padding: 4px 6px;
    }
    .aep-tab {
        margin-bottom: 0;
        white-space: nowrap;
    }
    /* 移动端页签是横排，「新增」固定在行末尾，不能沿用桌面端的 auto 外边距（会把它挤开） */
    .aep-tab-add-end {
        margin: 0;
    }
    .aep-tabs-tip {
        display: none;
    }
}
</style>
