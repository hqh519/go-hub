<template>
    <!--
        笔记管理页（v1.3.0）—— /memo
        ----------------------------------------------------------------------------
        三栏：左目录 / 中列表 / 右编辑器。
        移动端（<=900px）改成「列表 → 编辑」两级，目录放进抽屉：
        硬塞三栏在手机上每栏只有 100px 宽，谁也看不清。
    -->
    <div
        ref="pageEl"
        class="memo-page"
        :class="[
            { 'is-mobile': isMobile, 'is-topbar-hidden': topbarHidden, 'has-instance-badge': instanceSeq > 0 },
            pageThemeClass,
        ]"
        :style="instanceBadgeStyle"
    >
        <div class="memo-topbar">
            <DashboardTabs active-tab="memo">
                <!--
                    v1.3.1.1（需求）：页面切换下拉尾部加「切换实例」，
                    与「我的发布」/「瞬间管理」完全一致（同一条 .page-option + 序号角标）。
                -->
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
            <div class="memo-topbar-right">
                <!--
                    v1.3.9.1（需求）：节点树里的「添加记事」按钮移到顶部栏「保存」左侧，
                    样式与「我的发布」页的「发布瞬间」一致 —— 桌面端大图标 + 文字，
                    移动端只显示小图标按钮。
                -->
                <button
                    type="button"
                    class="memo-publish-btn"
                    :title="$t('memo.createNote')"
                    @click="openCreateDialog()"
                >
                    <font-awesome-icon icon="plus" class="memo-publish-icon" />
                    <span class="memo-publish-text">{{ $t('memo.createNote') }}</span>
                </button>
                <!--
                    v1.3.4（需求）：保存按钮从工具栏最后一行移到顶部栏。
                    桌面端排在「编辑器设置」左侧，移动端排在「返回笔记列表」左侧 ——
                    都靠「放在这一组的最前面」实现，不用为两个终端写两套顺序。
                -->
                <button
                    v-if="currentNote"
                    type="button"
                    class="memo-icon-btn memo-save-btn"
                    :title="$t('memo.save')"
                    @click="saveCurrent"
                >
                    <font-awesome-icon icon="save" />
                </button>
                <!--
                    v1.3.1.1：移动端编辑态原来靠顶栏下面那一条「返回 + 标题」回去，
                    那条已被需求移除，所以把「返回列表」收进顶栏右侧 —— 不然手机上
                    进到编辑器就再也回不到列表了。
                -->
                <button
                    v-if="isMobile && editingId"
                    type="button"
                    class="memo-icon-btn memo-back-tree-btn"
                    :title="$t('memo.openTree')"
                    @click="openTreeDrawer"
                >
                    <!--
                        v1.3.9.3（需求）：按参考图换成「目录树」图标 ——
                        左侧一条竖干、两段横枝，右侧两个实心文件夹。
                        自绘 SVG 而不套 FontAwesome：参考图的「竖干 + 两枝 + 双文件夹」
                        在图标库里没有同款，凑出来的形状读不出「回到目录」。
                    -->
                    <svg class="memo-back-tree-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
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
                    v1.3.5（需求）：编辑器设置左侧增加「重新加载」，
                    与 /post 页右上角的刷新按钮同一套图标与交互口径。
                -->
                <button type="button" class="memo-icon-btn" :title="$t('memo.reload')" @click="reloadCurrent">
                    <font-awesome-icon icon="sync" />
                </button>
                <button type="button" class="memo-icon-btn" :title="$t('memo.editorSettings')" @click="openSettings">
                    <!-- v1.3.3.2（需求）：两个齿轮（cogs）太容易和「系统设置」混，换成滑杆 -->
                    <font-awesome-icon icon="sliders-h" />
                </button>
            </div>
        </div>

        <div class="memo-cols">
            <!--
                左：记事树（v1.3.9）
                目录与笔记合并成「文档节点」：每个节点本身就是一篇笔记，
                点节点 = 打开这篇笔记，同时可以在它下面继续挂子笔记。
            -->
            <aside
                v-show="!isMobile || treeDrawer || (!editingId && !selectedId && !previewNode && activeFolder !== '__trash' && !bootingNote)"
                class="memo-col memo-col-tree"
                :class="{ 'is-drawer': isMobile && treeDrawer }"
                :style="isMobile ? null : { flexBasis: `${treeWidth}px`, maxWidth: `${treeWidth}px` }"
                @contextmenu.prevent
            >
                <MemoTree
                    ref="tree"
                    :active="activeFolder"
                    :instance-id="instanceId"
                    @select="onPickNode"
                    @create="openCreateDialog()"
                    @create-child="onCreateChild"
                    @changed="onTreeChanged"
                    @trash="openTrash"
                    @view-node="openNodeView"
                    @loaded="onTreeLoaded"
                    @node-settings-changed="onNodeSettingsChanged"
                />
                <!--
                    v1.3.3（需求）：桌面端树栏可以拖边框改宽度。
                    宽度存 localStorage，下次进来还是上次的宽度。
                -->
                <span
                    v-if="!isMobile"
                    class="memo-tree-resizer"
                    :title="$t('memo.treeResize')"
                    @pointerdown.prevent="startTreeResize"
                ></span>
            </aside>
            <!-- v1.4.1.1（需求）：移动端节点树从左侧边缘滑出（v1.4.1.7 起宽 92%、高 100%） -->
            <div v-if="isMobile && treeDrawer" class="memo-tree-mask" @click="closeTreeDrawer"></div>

            <!-- 右：回收站 / 编辑器（两栏，v1.3.9 去掉中间列表栏） -->
            <main
                v-show="!isMobile || editingId || selectedId || bootingNote || !!previewNode || activeFolder === '__trash'"
                class="memo-col memo-col-editor"
            >
                <!--
                    v1.3.9.1（需求）：移动端进入「回收站」时文档树被隐藏，
                    顶栏的返回按钮又只在编辑态显示 —— 会卡在回收站回不去。
                    这里补一条带返回按钮的标题栏（仅移动端显示）。
                -->
                <div v-if="isMobile && activeFolder === '__trash'" class="memo-trash-bar">
                    <button type="button" class="memo-trash-back" @click="backToTree">
                        <font-awesome-icon icon="chevron-left" />
                        {{ $t('common.back') }}
                    </button>
                    <span class="memo-trash-title">{{ $t('memo.trash') }}</span>
                </div>
                <!-- 回收站：仍用列表形态（它没有树结构，逐条恢复 / 彻底删除最直接） -->
                <MemoList
                    v-if="activeFolder === '__trash'"
                    ref="trashList"
                    folder-id="__trash"
                    :active-id="''"
                    :folders="[]"
                    @changed="onTrashChanged"
                />
                <!--
                    v1.3.9.3（需求）：「查看节点」—— 右栏以列表形式列出该节点下的所有子级文档，
                    版式与回收站一致（标题 / 两行简介 / 日期 / 字数），点条目进编辑器。
                -->
                <div v-else-if="previewNode" class="memo-node-view">
                    <div class="memo-node-view-bar">
                        <button type="button" class="memo-trash-back" @click="closeNodeView">
                            <font-awesome-icon icon="chevron-left" />
                            {{ $t('common.back') }}
                        </button>
                        <span class="memo-trash-title">{{ previewNode.title || $t('memo.nodeDocs') }}</span>
                    </div>
                    <MemoList
                        ref="previewList"
                        :folder-id="previewNode.id"
                        :active-id="selectedId"
                        deep
                        hide-create
                        :folders="[]"
                        @select="openNote"
                        @changed="onPreviewChanged"
                    />
                </div>
                <template v-else>
                    <MemoEditor
                        v-if="currentNote"
                        ref="editor"
                        :note="currentNote"
                        :instance-id="instanceId"
                        :toolbar-config="editorSettings.toolbarLines"
                        :editor-config="editorSettings"
                        :node-settings="nodeSettings"
                        :topbar-hidden="topbarHidden"
                        @saved="onSaved"
                        @publish-moment="onPublishMoment"
                        @reload="reloadNote"
                        @tree-refresh="refreshTree"
                        @open-note="openNote"
                    />
                    <!--
                        v1.4.1.7（需求）：移动端刷新编辑页时，先等深链的记事加载完再决定显示什么。
                        以前这一小段时间里 currentNote 还是空的，页面会先闪一下目录树
                        （移动端「没选中就显示树」），加载完才切到编辑器。
                    -->
                    <div v-else-if="bootingNote" class="memo-blank">
                        <div v-loading="true" class="memo-boot-loading"></div>
                    </div>
                    <!--
                        v1.4.1.9（需求）：桌面端没打开任何记事时，右栏默认加载
                        「笔记」分类下的记事列表（与「我的发布 → 笔记」同一份数据、同一套卡片），
                        不再只放一个空态图标。移动端右栏在未选中时本来就不显示，保持原样。
                    -->
                    <div v-else-if="!isMobile" class="memo-blank memo-home">
                        <div class="memo-home-head">
                            <span class="memo-home-title">
                                <font-awesome-icon icon="file-lines" />{{ $t('memo.allNotes') }}
                            </span>
                            <button type="button" class="memo-blank-btn" @click="openCreateDialog()">
                                <font-awesome-icon icon="plus" />{{ $t('memo.createNote') }}
                            </button>
                        </div>
                        <MemoBrowsePanel
                            ref="homeList"
                            :instance-id="instanceId"
                            @open="openNote"
                            @create="openCreateDialog()"
                        />
                    </div>
                    <div v-else class="memo-blank">
                        <font-awesome-icon icon="file-lines" class="memo-blank-icon" />
                        <p class="memo-blank-title">{{ $t('memo.pickOrCreate') }}</p>
                        <button type="button" class="memo-blank-btn" @click="openCreateDialog()">
                            {{ $t('memo.createNote') }}
                        </button>
                    </div>
                </template>
            </main>
        </div>

        <!--
            v1.3.9（需求）：新建按钮先选类型。
            v1.3.9.1：弹窗抽成公共组件 MemoCreateTypeDialog ——
            /memo 顶部「添加记事」、首页「发布」模式的「笔记」、「我的发布」的「笔记」
            三处共用同一份 UI 与创建逻辑，避免三份拷贝各改各的。
        -->
        <MemoCreateTypeDialog
            v-model="createDlgVisible"
            :parent-id="createParentId"
            @created="onMemoCreated"
        />

        <!--
            v1.3.1.2（需求：选中文字「发布到瞬间」）——
            复用发布中心的同一个弹窗，发布完关掉就回到编辑器，不发生页面跳转。
        -->
        <MomentPublishDialog
            v-model="momentDlgVisible"
            :instance-id="instanceId"
            :preset-content="momentDraft"
            @saved="onMomentSaved"
        />

        <!-- v1.3.1.1：切换实例弹窗（与「我的发布」/「瞬间管理」同一个组件） -->
        <InstanceSwitchDialog
            v-model="showInstanceDialog"
            :instance-id="instanceId"
            :instances="instances"
            @switch="switchInstanceTo"
            @manage="openInstanceManagement"
        />

        <!-- 编辑器设置 -->
        <el-dialog v-model="settingsVisible" :title="$t('memo.editorSettings')" width="560px" append-to-body class="memo-settings-dialog">
            <div class="ms-field">
                <label class="ms-label">{{ $t('memo.toolbarConfig') }}</label>
                <p class="ms-tip">{{ $t('memo.toolbarTip') }}</p>
                <textarea v-model="settingsDraft.toolbar" class="ms-textarea" rows="5" spellcheck="false"></textarea>
                <!--
                    v1.3.2（需求）：可用工具改为可点击 —— 点一下复制工具名，
                    并在最下方显示刚复制的是哪一个（方便直接粘进上面的配置框）。
                -->
                <p class="ms-tip ms-avail">{{ $t('memo.toolbarAvail') }}：</p>
                <!--
                    v1.3.3.3（需求）：悬停 / 点击工具名都要能看见它的中文名称。
                    工具名本身是配置里要填的英文标识，光看 `pasteEscaped` 猜不出是「转义粘贴」。
                -->
                <div class="ms-token-list">
                    <el-tooltip
                        v-for="tk in availableToolList"
                        :key="'tk-' + tk"
                        :content="tokenLabel(tk)"
                        placement="top"
                        :show-after="120"
                    >
                        <button
                            type="button"
                            class="ms-token"
                            @click="copyToken(tk)"
                        >{{ tk }}</button>
                    </el-tooltip>
                </div>
                <p class="ms-copied">{{ copiedTool ? $t('memo.tokenCopied', { name: copiedTool }) : $t('memo.tokenCopyTip') }}</p>
            </div>
            <!-- v1.4.1（需求）：回车插入实体换行 -->
            <div class="ms-field ms-row">
                <div>
                    <label class="ms-label">{{ $t('memo.hardBreakOnEnter') }}</label>
                    <p class="ms-tip">{{ $t('memo.hardBreakOnEnterTip') }}</p>
                </div>
                <el-switch v-model="settingsDraft.hardBreakOnEnter" />
            </div>
            <!--
                v1.3.1.2（需求）：「输入工具配置」改名「光标工具栏配置」，
                「/菜单工具配置」改名「/命令菜单配置」。
                改名不是整齐癖 —— 前者现在真的是跟着光标走的一条工具栏，
                后者弹出的就是一个命令清单（含分隔线），名字跟实物对上才好互相指代。
            -->
            <div class="ms-field">
                <label class="ms-label">{{ $t('memo.inputToolsConfig') }}</label>
                <p class="ms-tip">{{ $t('memo.inputToolsTip') }}</p>
                <textarea v-model="settingsDraft.inputTools" class="ms-textarea" rows="3" spellcheck="false"></textarea>
            </div>
            <div class="ms-field">
                <label class="ms-label">{{ $t('memo.slashToolsConfig') }}</label>
                <p class="ms-tip">{{ $t('memo.slashToolsTip') }}</p>
                <textarea v-model="settingsDraft.slashTools" class="ms-textarea" rows="4" spellcheck="false"></textarea>
            </div>
            <!-- v1.3.2（需求）：右键与各类选中对象的工具配置 -->
            <div class="ms-field">
                <label class="ms-label">{{ $t('memo.ctxToolsConfig') }}</label>
                <p class="ms-tip">{{ $t('memo.ctxToolsTip') }}</p>
                <textarea v-model="settingsDraft.rightClickTools" class="ms-textarea" rows="3" spellcheck="false"></textarea>
            </div>
            <div class="ms-field">
                <label class="ms-label">{{ $t('memo.selTextToolsConfig') }}</label>
                <p class="ms-tip">{{ $t('memo.selToolsTip') }}</p>
                <textarea v-model="settingsDraft.selectionTools" class="ms-textarea" rows="3" spellcheck="false"></textarea>
            </div>
            <!--
                v1.3.4（需求）：选中图片 / 视频 / 音频 / 文件四个工具配置项移除，
                媒体选中条统一使用内置默认工具。
            -->
            <!--
                v1.3.2（需求）：原来的 H1-H6 数字输入框太小，改成多行 CSS。
                选择器会自动限定在编辑器正文区（.me-wysiwyg）内，不会污染全站样式。
            -->
            <!--
                v1.4.1（需求）：这一组改名「编辑区样式设置」，并加入编辑区背景色。
                背景色留空 = 出厂默认（白天 #C7EDCC，夜间跟随暗色主题）。
            -->
            <div class="ms-field">
                <label class="ms-label">{{ $t('memo.styleTitle') }}</label>
                <p class="ms-tip">{{ $t('memo.styleCssTip') }}</p>
                <textarea
                    v-model="settingsDraft.customCss"
                    class="ms-textarea ms-css-textarea"
                    rows="6"
                    spellcheck="false"
                    :placeholder="cssPlaceholder"
                ></textarea>
            </div>
            <div class="ms-field ms-row">
                <div>
                    <label class="ms-label">{{ $t('memo.editorBgColor') }}</label>
                    <p class="ms-tip">{{ $t('memo.editorBgColorTip') }}</p>
                </div>
                <div class="ms-color-pick">
                    <el-color-picker v-model="settingsDraft.bgColor" size="small" :predefine="editorBgPresets" />
                    <button
                        v-if="settingsDraft.bgColor"
                        type="button"
                        class="ms-color-reset"
                        @click="settingsDraft.bgColor = ''"
                    >{{ $t('memo.editorBgReset') }}</button>
                </div>
            </div>

            <!--
                v1.4.1.8（需求）：普通文本 / 代码块默认字号。
                正文基准从写死的 15px 改成可调，标题仍按 em 跟随正文缩放；
                代码块只影响围栏代码，行内代码继续按正文的 0.92em 走。
            -->
            <div class="ms-field ms-row">
                <div>
                    <label class="ms-label">{{ $t('memo.textFontSize') }}</label>
                    <p class="ms-tip">{{ $t('memo.textFontSizeTip') }}</p>
                </div>
                <el-input-number
                    v-model="settingsDraft.styles.textSize"
                    class="ms-num"
                    :min="10"
                    :max="32"
                    :step="1"
                    controls-position="right"
                />
            </div>
            <div class="ms-field ms-row">
                <div>
                    <label class="ms-label">{{ $t('memo.codeFontSize') }}</label>
                    <p class="ms-tip">{{ $t('memo.codeFontSizeTip') }}</p>
                </div>
                <el-input-number
                    v-model="settingsDraft.styles.codeSize"
                    class="ms-num"
                    :min="9"
                    :max="28"
                    :step="1"
                    controls-position="right"
                />
            </div>

            <!-- v1.3.1.2：滚动吸附（PC / 移动端各自独立） -->
            <div class="ms-field">
                <label class="ms-label">{{ $t('memo.stickyTitle') }}</label>
                <p class="ms-tip">{{ $t('memo.stickyTip') }}</p>
                <div class="ms-sticky-table">
                    <div class="ms-sticky-head">
                        <span></span>
                        <span>{{ $t('memo.stickyPc') }}</span>
                        <span>{{ $t('memo.stickyMobile') }}</span>
                    </div>
                    <div v-for="row in stickyRows" :key="`st-${row.key}`" class="ms-sticky-row">
                        <span class="ms-sticky-name">{{ $t(row.label) }}</span>
                        <el-switch v-model="settingsDraft.sticky.pc[row.key]" size="small" />
                        <el-switch v-model="settingsDraft.sticky.m[row.key]" size="small" />
                    </div>
                </div>
            </div>
            <div class="ms-field ms-row">
                <div>
                    <label class="ms-label">{{ $t('memo.colorMode') }}</label>
                    <p class="ms-tip">{{ $t('memo.colorModeTip') }}</p>
                </div>
                <el-select v-model="settingsDraft.theme" style="width: 140px">
                    <el-option :label="$t('memo.themeAuto')" value="auto" />
                    <el-option :label="$t('memo.themeLight')" value="light" />
                    <el-option :label="$t('memo.themeDark')" value="dark" />
                </el-select>
            </div>
            <div class="ms-field ms-row">
                <div>
                    <label class="ms-label">{{ $t('memo.historyInterval') }}</label>
                    <p class="ms-tip">{{ $t('memo.historyIntervalTip') }}</p>
                </div>
                <el-input-number v-model="settingsDraft.historyInterval" :min="1" :max="120" :step="1" controls-position="right" style="width: 140px" />
            </div>
            <div class="ms-field ms-row">
                <div>
                    <label class="ms-label">{{ $t('memo.blockIds') }}</label>
                    <p class="ms-tip">{{ $t('memo.blockIdsTip') }}</p>
                </div>
                <el-switch v-model="settingsDraft.blockIds" />
            </div>
            <p class="ms-tip ms-owner">{{ $t('memo.settingsPerUser') }}</p>
            <template #footer>
                <el-button @click="settingsVisible = false">{{ $t('common.cancel') }}</el-button>
                <el-button type="primary" :loading="settingsSaving" @click="saveSettings">{{ $t('common.confirm') }}</el-button>
            </template>
        </el-dialog>
    </div>
</template>

<script>
import { ElMessage } from 'element-plus';
import axios from '@/utils/axios';
import DashboardTabs from '@/components/DashboardTabs.vue';
import InstanceSwitchDialog from '@/components/InstanceSwitchDialog.vue';
import MomentPublishDialog from '@/components/notes/MomentPublishDialog.vue';
import MemoTree from '@/components/memo/MemoTree.vue';
import MemoList from '@/components/memo/MemoList.vue';
import MemoBrowsePanel from '@/components/article/MemoBrowsePanel.vue';
import MemoEditor from '@/components/memo/MemoEditor.vue';
import MemoCreateTypeDialog from '@/components/memo/MemoCreateTypeDialog.vue';
import { DEFAULT_TOOLBAR_LINES, TOOLBAR_TOKENS, DEFAULT_INPUT_TOOLS, DEFAULT_CUSTOM_CSS, DEFAULT_STICKY } from '@/utils/memoEditorConfig';
import { setMemoInstance, fetchNote, createNode as apiCreateNode, memoError } from '@/utils/memoApi';
import { DEFAULT_NODE_SETTINGS } from '@/utils/memoNodeSettings';
import { excerptOf } from '@/utils/markdown';
import { ensureInstanceUnlocked, revokeInstanceUnlock } from '@/utils/instanceSwitch';
import { setEmptyStackBackHandler } from '@/utils/layerStack';

export default {
    name: 'MemoPage',
    components: { DashboardTabs, MemoTree, MemoList, MemoBrowsePanel, MemoEditor, MemoCreateTypeDialog, InstanceSwitchDialog, MomentPublishDialog },
    data() {
        return {
            isMobile: false,
            /** v1.4.1.1（需求）：移动端节点树抽屉是否展开 */
            treeDrawer: false,
            /** 当前实例（'' = 默认实例），口径同其它后台页 */
            instance: '',
            /** '' 未选 / '__trash' 回收站 / 笔记节点 id */
            activeFolder: '',
            /** 树节点（v1.3.9：扁平数组，组件内部组树；这里保留一份供「被删节点是否在当前链上」判断） */
            folders: [],
            selectedId: '',
            currentNote: null,
            /**
             * v1.4.1.7（需求）：移动端刷新编辑页时不要先闪一下目录树。
             * 深链带 id 进来时先记下它，等记事真正加载完再放开目录树的显隐判断；
             * 见 created() / openNote()。
             */
            bootNoteId: '',
            /**
             * v1.3.9.3（需求：节点「查看节点」）：非空 = 右栏以列表形式展示该节点的全部子级文档。
             * { id, title }；点列表里的文档会打开编辑器（并清空它）。
             */
            previewNode: null,
            /** v1.3.9：新建类型选择弹窗（v1.3.9.1 起抽成 MemoCreateTypeDialog 公共组件） */
            createDlgVisible: false,
            /** 非空 = 在该节点下新建子笔记（不再套默认目录） */
            createParentId: '',
            // v1.3.9.1：文档树节点设置（行高 / 关系线 / 图标），透传给编辑器标题栏
            nodeSettings: { ...DEFAULT_NODE_SETTINGS, typeIcons: { ...DEFAULT_NODE_SETTINGS.typeIcons } },
            treeDrawer: false,
            settingsVisible: false,
            /** v1.3.2：刚复制的工具名（显示在可用工具列表最下方） */
            copiedTool: '',
            settingsSaving: false,
            editorSettings: {
                toolbarLines: DEFAULT_TOOLBAR_LINES.slice(),
                blockIds: false,
                // v1.3.1.1：配色 / 输入工具 / 斜杠菜单 / 历史间隔（与后端 normalizeEditorSettings 同结构）
                theme: 'auto',
                inputLines: [DEFAULT_INPUT_TOOLS],
                slashLines: [],
                historyInterval: 3,
                // v1.3.1.2：样式与吸附默认值；v1.3.7 换新出厂值
                styles: { h1: 1.75, h2: 1.45, h3: 1.24, h4: 1.1, h5: 1, h6: 0.94, lineHeight: 1.75, textSize: 18, codeSize: 14, customCss: DEFAULT_CUSTOM_CSS },
                // v1.3.3.2：辅助栏吸附已移除，只剩工具栏 / 标题栏
                sticky: JSON.parse(JSON.stringify(DEFAULT_STICKY)),
            },
            settingsDraft: {
                toolbar: '',
                blockIds: false,
                theme: 'auto',
                inputTools: '',
                slashTools: '',
                rightClickTools: '',
                selectionTools: '',
                historyInterval: 3,
                /* v1.3.1.2：标题与正文样式 */
                styles: { h1: 1.75, h2: 1.45, h3: 1.24, h4: 1.1, h5: 1, h6: 0.94, lineHeight: 1.75, textSize: 18, codeSize: 14, customCss: DEFAULT_CUSTOM_CSS },
                /* v1.3.2：自定义 CSS（草稿层单独放一份，确认后才写回 styles.customCss） */
                customCss: '',
                /* v1.3.1.2：PC / 移动端各自的吸附开关；v1.3.7 换新出厂值 */
                // v1.3.3.2：辅助栏吸附已移除，只剩工具栏 / 标题栏
                sticky: JSON.parse(JSON.stringify(DEFAULT_STICKY)),
            },
            /** 吸附表格的行定义（两行 × 两列终端；v1.3.3.2 移除「辅助栏」） */
            stickyRows: [
                { key: 'toolbar', label: 'memo.stickyToolbar' },
                { key: 'title', label: 'memo.stickyTitleBar' },
            ],
            /* v1.3.1.2：从编辑器「发布到瞬间」带过去的正文 */
            momentDlgVisible: false,
            momentDraft: '',
            /* ── v1.3.1.1：切换实例 + 顶栏随滚动显隐 ── */
            showInstanceDialog: false,
            instances: [],
            topbarHidden: false,
            lastScrollTop: 0,
            /** v1.3.3：左侧树栏宽度（桌面端可拖拽） */
            treeWidth: 210,
        };
    },
    computed: {
        /** v1.4.1：背景色预置（护眼绿 / 纸白 / 米黄 / 淡蓝 / 浅灰） */
        editorBgPresets() {
            return ['#C7EDCC', '#FFFFFF', '#FBF3E4', '#E8F1FB', '#F2F3F5'];
        },
        /** v1.3.2：CSS 示例（不放 i18n —— 花括号会被当成插值占位符） */
        cssPlaceholder() {
            return 'h1 { font-size: 1.9em; color: #1f2937 }\np { line-height: 1.9 }';
        },
        /** v1.3.2：可用工具改成数组渲染，点一下即可复制 */
        availableToolList() {
            return Array.isArray(TOOLBAR_TOKENS) ? TOOLBAR_TOKENS : [];
        },

        /** 设置页里展示的「可用工具名」，与编辑器里的工具表同源，避免写死一份会漂移的文案 */
        availableTokens() {
            return TOOLBAR_TOKENS.join(' ');
        },
        instanceId() {
            /*
             * 实例 id 与其它后台页同一口径：读 localStorage 里「切换实例」写下的值。
             * 不放进 vuex —— 现有项目就是这么做的（见 NotesManagePage.readInstanceId），
             * 这里额外读一次 localStorage 是为了跨标签页切换实例后刷新生效。
             */
            return this.instance || '';
        },
        editingId() {
            return this.currentNote?.id || '';
        },
        /**
         * v1.4.1.7（需求）：深链记事还没加载完 —— 这段时间移动端既不显示目录树，
         * 也不显示「选择或创建」的空态，只放一个加载占位。
         */
        bootingNote() {
            return !!this.bootNoteId && !this.currentNote;
        },
        /**
         * v1.3.1.2（需求）：配色模式选白天 / 黑夜时，笔记管理页的目录栏、列表栏、顶部栏
         * 也要一起跟着变 —— 只改编辑器会出现「正文是黑的、两边是白的」的割裂感。
         *
         * 「跟随全局」返回空串，页面继续用全站主题变量（不干预）。
         */
        pageThemeClass() {
            const t = this.editorSettings?.theme;
            if (t === 'light') return 'page-theme-light';
            if (t === 'dark') return 'page-theme-dark';
            return '';
        },
        /** 当前实例在「创建时间升序」里的序号（1-based；默认实例为 0，不显示角标） */
        instanceSeq() {
            const cur = String(this.instanceId || '');
            if (!cur) return 0;
            const idx = this.instances.findIndex((i) => String(i.id) === cur);
            return idx >= 0 ? idx + 1 : 0;
        },
        /**
         * v1.3.5.1：把实例序号画到左上角「页面切换」按钮上。
         * 与 /post 的 instanceBadgeStyle 完全同款：序号用带圈数字 ①-⑳，
         * 通过 --instance-seq 变量交给 CSS 的 ::after，避免改动按钮 DOM 结构。
         */
        instanceBadgeStyle() {
            const n = this.instanceSeq;
            if (!n) return null;
            const circled = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪', '⑫', '⑬', '⑭', '⑮', '⑯', '⑰', '⑱', '⑲', '⑳'];
            const text = n <= circled.length ? circled[n - 1] : `(${n})`;
            return { '--instance-seq': `"${text}"` };
        },
    },
    watch: {
        /*
         * v1.3.9：不再在这里清空编辑器 —— 选节点与打开笔记是同一个动作（onPickNode），
         * watch 的异步执行会在 openNote 的 await 之后把刚设进去的 currentNote 清掉。
         */
    },
    created() {
        /*
         * v1.4.1.7（需求）：移动端刷新编辑页时不要先显示一下目录树。
         * 这里（首帧渲染之前）就把深链 id 记下来，模板据此先按住目录树，
         * 等 openNote 真正把 currentNote 填好（或失败）再放开。
         */
        this.bootNoteId = String(this.$route?.query?.id || '');
    },
    async mounted() {
        this.restoreTreeWidth();
        this.syncViewport();
        window.addEventListener('resize', this.syncViewport);
        /*
         * v1.3.1 起：移动端笔记编辑页禁止「屏幕边缘横滑 → 退出页面」。
         *
         * v1.3.9.3（需求）：边缘滑动一律不做页面内处理 ——
         *   · 在编辑页里滑：保持停在编辑页，不退回节点树、也不退页；
         *   · 在节点树里滑：同样什么都不做（不再走 history.back()）。
         * 「不后退」本身由 edgeSwipeGuard 在 touchmove 上 preventDefault 完成，
         * 这里只把回调消费掉（返回 true），不再触发任何页面动作。
         */
        setEmptyStackBackHandler(() => {
            /*
             * v1.4.1.10：聚焦块的 Esc 已改由编辑器自己登记「放行白名单」处理
             * （见 MemoEditor.mounted），这里不再转手，只负责把边缘横滑 / Esc 消费掉。
             */
            return true;
        });
        try {
            this.instance = localStorage.getItem('gohub_instance_id') || '';
        } catch (e) {
            this.instance = '';
        }
        // 不 await：实例锁的解锁弹窗可能等用户输入，等它会拖慢整页首屏
        ensureInstanceUnlocked(this.instance).catch(() => {});
        setMemoInstance(this.instance);
        // v1.3.1.1：顶栏随滚动显隐 —— 用捕获阶段监听，滚动发生在列表/编辑器内部也能收到
        this.$nextTick(() => {
            const el = this.$refs.pageEl;
            if (el) el.addEventListener('scroll', this.onPageScroll, true);
        });
        /*
         * v1.3.4（修「底部多滚出一块空白、滚不回顶部」）：
         * 笔记页本身是 100dvh + 内部滚动，但浏览器仍可能把 body 撑出一段可滚动区域
         * （移动端地址栏收起 / 内容高度变化时尤其明显）。一旦外层被滚下去，
         * 内层滚到顶也不会触发「显示顶栏」—— 因为滚的根本不是内层。
         * 这里锁住外层滚动，并额外监听一次 window 兜底。
         */
        this._bodyOverflow = document.body.style.overflow;
        this._htmlOverflow = document.documentElement.style.overflow;
        document.body.style.overflow = 'hidden';
        document.documentElement.style.overflow = 'hidden';
        window.addEventListener('scroll', this.onWindowScroll, { passive: true });
        this.fetchInstances();
        await this.loadSettings();
        // v1.3.3.3：量一次顶栏真实高度（收起时按它精确上移，不留间隔行）
        this.$nextTick(() => this.setupTopbarMetrics());
        // 深链：/memo?id=xxx 直接打开某篇（分享链接、刷新后恢复）
        const id = String(this.$route?.query?.id || '');
        /*
         * v1.3.9.1：/memo?create=1 —— 首页「发布」/「我的发布」的「笔记」入口跳过来后
         * 直接弹出创建记事类型选择页；创建完成后由 openNote 把 query 换成 id，
         * 于是「在前标签页跳转到创建的记事编辑页」自然成立，不需要新开标签页。
         * 标记读掉就删，避免刷新后重复弹窗。
         */
        const createFlag = String(this.$route?.query?.create || '');
        const wantCreate = !!createFlag && createFlag !== '0';
        if (wantCreate) {
            const q = { ...this.$route.query };
            delete q.create;
            this.$router.replace({ path: '/memo', query: q }).catch(() => {});
        }
        if (id) await this.openNote(id);
        else if (wantCreate) this.openCreateDialog();
    },
    beforeUnmount() {
        window.removeEventListener('resize', this.syncViewport);
        window.removeEventListener('scroll', this.onWindowScroll);
        // 还原被本页锁住的外层滚动
        if (this._bodyOverflow !== undefined) document.body.style.overflow = this._bodyOverflow;
        if (this._htmlOverflow !== undefined) document.documentElement.style.overflow = this._htmlOverflow;
        this._bodyOverflow = undefined;
        this._htmlOverflow = undefined;
        if (this._tbRO) {
            this._tbRO.disconnect();
            this._tbRO = null;
        }
        this.restorePageTheme();
        const el = this.$refs.pageEl;
        if (el) el.removeEventListener('scroll', this.onPageScroll, true);
        // 兜底是全局单例，离开页面必须摘掉 —— 否则别的页面按 Esc 会莫名其妙没反应
        setEmptyStackBackHandler(null);
    },
    methods: {
        syncViewport() {
            this.isMobile = window.innerWidth <= 900;
        },
        /** v1.3.3.3：把顶栏真实高度写进 --memo-tb-h（顶栏收起时按它精确上移） */
        setupTopbarMetrics() {
            const el = this.$refs.pageEl;
            const bar = el && el.querySelector('.memo-topbar');
            if (!bar) return;
            const apply = () => {
                const h = Math.round(bar.getBoundingClientRect().height);
                if (h > 0) el.style.setProperty('--memo-tb-h', `${h}px`);
            };
            apply();
            if (this._tbRO) this._tbRO.disconnect();
            if (typeof ResizeObserver !== 'undefined') {
                this._tbRO = new ResizeObserver(apply);
                this._tbRO.observe(bar);
            }
        },
        /**
         * v1.3.3.3（需求：配色模式要和「跟随全局」时完全一致，且只影响 /memo）
         *
         * 做法不是「再抄一份深色变量」—— 抄出来的色值永远会和全局主题慢慢跑偏
         * （上一版就是这样：页面用了 #16181d，全局是 #2B2B2B，观感对不上）。
         * 这里直接把全局主题用的那个 `html.dark` 类按设置加上 / 去掉：
         *   · 设置=黑夜 → 加 dark（与全局深色完全同一套变量）
         *   · 设置=白天 → 去 dark（与全局浅色完全同一套变量）
         *   · 跟随全局 → 还原成进来之前的状态
         * 因为只在本页停留期间生效，离开时 beforeUnmount 会还原，不会污染其它页面。
         */
        applyPageTheme() {
            if (typeof document === 'undefined') return;
            const html = document.documentElement;
            const t = this.editorSettings?.theme;
            const wasDark = this._themeWasDark === undefined
                ? html.classList.contains('dark')
                : this._themeWasDark;
            if (this._themeWasDark === undefined) this._themeWasDark = wasDark;
            if (t === 'dark') html.classList.add('dark');
            else if (t === 'light') html.classList.remove('dark');
            else if (wasDark) html.classList.add('dark');
            else html.classList.remove('dark');
        },
        restorePageTheme() {
            if (typeof document === 'undefined') return;
            if (this._themeWasDark === undefined) return;
            document.documentElement.classList.toggle('dark', this._themeWasDark);
            this._themeWasDark = undefined;
        },
        onTreeLoaded(payload) {
            // v1.3.9：树返回扁平节点数组（旧版是 folders + unfiled）
            this.folders = Array.isArray(payload?.nodes) ? payload.nodes : [];
            /*
             * v1.4.1.1（需求）：进入 /memo 且没打开任何记事时，
             * 左侧默认落在「笔记」这个一级分类上（高亮 + 已展开），
             * 而不是停在一片没有任何选中的空态。
             */
            if (!this.activeFolder && !this.selectedId) {
                const roots = Array.isArray(payload?.roots) ? payload.roots : [];
                const noteRoot = roots.find((n) => String(n?.title || '') === '笔记')
                    || (this.folders || []).find((n) => String(n?.title || '') === '笔记' && !n.parentId);
                if (noteRoot?.id) this.activeFolder = String(noteRoot.id);
            }
            // v1.3.9.1：节点设置接口偶发失败时 node-settings-changed 不会触发，这里兜一次底
            if (payload?.nodeSettings) this.nodeSettings = payload.nodeSettings;
        },
        onNodeSettingsChanged(settings) {
            this.nodeSettings = settings || { ...DEFAULT_NODE_SETTINGS };
        },
        async openNote(id) {
            if (!id) return;
            // v1.3.9.3：从「查看节点」列表点进文档 → 收起列表，右栏换回编辑器
            this.previewNode = null;
            this.selectedId = id;
            // 深链 / 编辑器内跳转时同步树高亮
            if (this.activeFolder !== '__trash') this.activeFolder = id;
            try {
                const note = await fetchNote(id);
                // 详情里的 contentFormat 老数据是 ''（瞬间纯文本），笔记一律 markdown
                this.currentNote = note;
                if (this.$route?.query?.id !== id) {
                    this.$router.replace({ path: '/memo', query: { ...this.$route.query, id } }).catch(() => {});
                }
            } catch (e) {
                ElMessage.error(memoError(e).message || this.$t('memo.loadFail'));
            } finally {
                /* v1.4.1.7：深链首开结束（成功或失败）后放开目录树显隐 */
                this.bootNoteId = '';
            }
        },
        async reloadNote(id) {
            if (!id) return;
            const note = await fetchNote(id).catch(() => null);
            if (note) this.currentNote = note;
        },
        /**
         * v1.3.9.2（修「创建子页并引用后引用消失」）：
         * 新建子页只改了「树」和「编辑区里的引用」，当前这篇的正文并没有变。
         * 之前这里调的是 reloadNote(当前 id)，会把 currentNote 换成服务端的旧正文，
         * 编辑器 applyNote 一触发就 setContent 把刚插入的引用冲掉了（随后自动保存
         * 又把这份没有引用的正文写回库里）。所以只单独刷新文档树。
         */
        async refreshTree() {
            await this.$refs.tree?.reload?.();
        },
        /**
         * v1.3.5（需求：编辑页顶部栏「编辑页设置」左侧的重新加载按钮）
         * 与 /post 的刷新一样是「重新拉一次数据」；但编辑页有未保存正文，
         * 直接重拉会把本地改动冲掉，所以脏数据时先确认一次。
         */
        async reloadCurrent() {
            const ed = this.$refs.editor;
            if (ed && ed.dirty) {
                try {
                    await this.$confirm(this.$t('memo.reloadTip'), this.$t('memo.reload'), {
                        type: 'warning',
                        confirmButtonText: this.$t('common.confirm'),
                        cancelButtonText: this.$t('common.cancel'),
                    });
                } catch (e) {
                    return;
                }
            }
            // v1.3.9.1（需求）：刷新要重新加载当前页面内容，文档树栏也一起重载
            await this.$refs.tree?.reload?.();
            // 回收站是列表形态，同样跟着刷一次（没有 reload 方法的组件会被可选链跳过）
            await this.$refs.trashList?.reload?.();
            await this.reloadNote(this.selectedId);
        },
        /** v1.3.4：顶部栏保存按钮 → 转给编辑器（保存逻辑仍只有一份） */
        saveCurrent() {
            const ed = this.$refs.editor;
            if (ed && typeof ed.saveNow === 'function') ed.saveNow();
        },
        /** v1.3.9：移动端从编辑器回到记事树 */
        /* v1.4.1.1（需求）：移动端节点树抽屉 —— 从左侧边缘滑出；v1.4.1.7 宽 92% */
        openTreeDrawer() {
            this.treeDrawer = true;
        },
        closeTreeDrawer() {
            this.treeDrawer = false;
        },
        backToTree() {
            this.treeDrawer = false;
            this.currentNote = null;
            this.previewNode = null;
            this.selectedId = '';
            this.activeFolder = '';
            if (this.$route?.query?.id) {
                const q = { ...this.$route.query };
                delete q.id;
                this.$router.replace({ path: '/memo', query: q }).catch(() => {});
            }
        },
        /* ── v1.3.1.1：切换实例（复刻「我的发布」） ───────────────── */

        /** 拉本人可见的实例列表（不含默认实例），按创建时间升序 —— 与瞬间页同一口径 */
        async fetchInstances() {
            try {
                const res = await axios.get('/api/instances');
                const list = Array.isArray(res.data) ? res.data : [];
                this.instances = [...list].sort((a, b) => {
                    const ta = new Date(a.createdAt).getTime() || 0;
                    const tb = new Date(b.createdAt).getTime() || 0;
                    return ta - tb;
                });
            } catch (e) {
                this.instances = [];
            }
        },
        openInstanceFromPageSwitch(closeFn) {
            this.showInstanceDialog = true;
            if (typeof closeFn === 'function') closeFn();
        },
        /**
         * 切换实例。
         *
         * 与「我的发布」完全一致：先过切换密码守卫 → 作废离开实例的通行证 →
         * 写 localStorage → 整页重载（所有与实例相关的数据重新按新实例拉一遍，
         * 不做「局部刷新」，避免漏掉某处缓存导致串实例）。
         */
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
        /** 「实例管理」→ 用户编辑页的实例管理锚点（与瞬间页同一入口） */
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
            try {
                win.location.href = url;
            } catch (e) {
                window.open(url, '_blank', 'noopener');
            }
        },
        /**
         * 顶栏随滚动显隐。
         *
         * v1.3.3.2（需求）：
         *   · 滚到底部时**不要**把顶栏显示出来（原来到底会强制展开，是为了压住振荡；
         *     现在改成「到底保持收起」，不存在展开→高度变化→再触发滚动这条回路）；
         *   · 回滚时只有滚到「距顶部 < 200px」才显示顶栏，其它位置一律保持隐藏 ——
         *     上滑一点点就弹出来会挡住正文。
         *
         * 滚动事件来自子容器（列表 / 编辑器正文），用捕获阶段统一收口；
         * `scroll` 不冒泡，但捕获阶段可以看到 —— 这是不往每个子组件塞回调的最小代价。
         */
        /** v1.3.4：外层（window）如果还能滚，滚回顶部时无条件把顶栏放出来 */
        onWindowScroll() {
            const top = window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;
            // v1.3.4.1（需求）：只有滚到距顶部 50px 以内才放出顶栏
            if (top < 50) this.setTopbarHidden(false);
        },
        /**
         * v1.3.9.1（修「滑到最底部时顶部栏一直闪烁跳动」）：
         * 顶栏显隐统一走这里并加 350ms 切换锁定 ——
         * 顶栏收起 / 展开会改变顶部占位高度，下方滚动容器的可滚动区间随之变化，
         * 滚动位置会被浏览器重新 clamp 并再触发一次 scroll，形成
         * 「收起 → 高度变化 → 再触发 → 展开 → …」的闪烁跳动回路（桌面端同样存在）。
         * 切换后的短暂锁窗把这条回路掐断；350ms 足够过渡动画走完，正常操作无感。
         */
        setTopbarHidden(v) {
            if (this.topbarHidden === v) return;
            const now = Date.now();
            if (this._tbSwitchAt && now - this._tbSwitchAt < 350) return;
            this.topbarHidden = v;
            this._tbSwitchAt = now;
        },
        onPageScroll(e) {
            const el = e.target;
            // document 级滚动没有 scrollTop 属性，单独兜一下
            if (el === document || el === window || el === document.documentElement || el === document.body) {
                this.onWindowScroll();
                return;
            }
            if (!el || typeof el.scrollTop !== 'number') return;
            /*
             * v1.3.4.2（需求：左右滑动工具栏会误触发顶栏显示）
             * 编辑器工具栏、标签行这类「只能横向滚、纵向不可滚」的容器，
             * 它们的 scroll 会被 .memo-page 上的捕获监听收到（scroll 不冒泡，
             * 捕获阶段能看见所有后代）。横向滑动与页面位置无关，
             * 直接不参与顶栏显隐，避免顶栏被滑出来。
             */
            const scrollX = el.scrollWidth - el.clientWidth;
            const scrollY = el.scrollHeight - el.clientHeight;
            if (scrollX > 4 && scrollY < 80) return;
            /*
             * v1.3.9.1：可滚范围太小的容器不参与「自动收起」。
             * 顶栏收起 / 展开本身就会改变容器高度（±顶栏高度），当可滚范围只有几十像素时，
             * 一收就够不着底、一放又刚好够，任何一条规则都会把另一条推翻 —— 表现就是顶栏
             * 在底部反复闪烁跳动。这里只在「确实停在顶部」时把顶栏放出来，永不主动收起。
             */
            if (scrollY < 120) {
                const t0 = el.scrollTop;
                if (t0 < 50 && (!this._tbSwitchAt || Date.now() - this._tbSwitchAt > 400)) this.setTopbarHidden(false);
                return;
            }
            const top = el.scrollTop;
            const last = typeof el.__memoLastTop === 'number' ? el.__memoLastTop : top;
            el.__memoLastTop = top;
            /*
             * v1.3.9.1（根治「滑到最底部时顶部栏一直闪烁跳动」）：
             * 先过滤「不是用户滚出来的位移」再去判断显隐。
             * 顶栏一收，下方容器瞬间长高 55px，浏览器会把 scrollTop 重新 clamp 并
             * 补发一次 scroll —— 这类事件的位移通常只有几像素、方向还和用户相反。
             * 以前的代码在过滤之前就执行「到底→收」「top<50→放」，
             * 于是 clamp 事件把顶栏放出来、放出来又变矮、再触发收起……来回闪。
             * 现在：位移 < 4px 一律当噪声丢掉，方向只看真实滚动。
             */
            const delta = top - last;
            if (Math.abs(delta) < 4) return;
            /*
             * v1.3.9.1（根治闪烁的关键）：识别「我们自己造成的位移」。
             * 顶栏一收 / 一放，下方容器高度正好变化 ±顶栏高度，浏览器随之把
             * scrollTop clamp 掉同样的像素数，并补发一次 scroll。这类事件的位移
             * 与顶栏高度几乎相等，且发生在切换后的一瞬 —— 直接丢掉。
             * 不丢掉的话：到底收起 → clamp 上移 → 「top<50 就显示」→ 又变矮 → 再收起，
             * 就是用户看到的「一直闪烁跳动」。
             */
            const tbH = parseInt(
                getComputedStyle(this.$refs.pageEl || document.documentElement).getPropertyValue('--memo-tb-h'),
                10,
            ) || 56;
            if (Date.now() - (this._tbSwitchAt || 0) < 260 && Math.abs(delta) <= tbH + 4) return;
            /*
             * v1.3.9.3（需求：滚动好一会顶栏才开始隐藏，要跟手一些）
             * 起手阈值从 50px 收到 12px：手指一动、页面真的动了就收起，
             * 不必先滚掉半个顶栏高度。反向同理 —— 回到 12px 以内立刻放出。
             * 12px 仍能过滤掉触摸抖动，不会在顶部一碰就闪。
             */
            const TURN_AT = 12;
            const down = delta > 0;
            if (down) {
                const atBottom = scrollY - top <= 48;
                // 到底保持收起（v1.3.3.2 需求：不要为了压振荡在底部强行展开）
                if (atBottom || top >= TURN_AT) this.setTopbarHidden(true);
                return;
            }
            // 上滑：只有回到距顶部 12px 以内才放出顶栏，其它位置保持隐藏
            if (top < TURN_AT) this.setTopbarHidden(false);
        },
        /* ── v1.3.1.2：编辑器「发布到瞬间」 ─────────────────────── */
        onPublishMoment(text) {
            this.momentDraft = String(text || '');
            this.momentDlgVisible = true;
        },
        onMomentSaved() {
            this.momentDlgVisible = false;
            this.momentDraft = '';
            ElMessage.success(this.$t('memo.publishToMomentDone'));
        },

        async createNote() {
            // v1.3.9：旧入口保留，统一走类型选择弹窗
            this.openCreateDialog();
        },
        /** 树节点点击 = 打开这篇笔记（节点本身就是文档） */
        async onPickNode(id) {
            if (!id) return;
            this.treeDrawer = false;
            this.activeFolder = id;
            if (id !== this.selectedId) this.currentNote = null;
            await this.openNote(id);
        },
        openTrash() {
            this.activeFolder = '__trash';
            this.previewNode = null;
            this.currentNote = null;
            this.selectedId = '';
        },
        /**
         * v1.3.9.3（需求）：节点「查看节点」。
         * 右栏切到列表，树上保持该节点高亮（activeFolder 仍指向它），
         * 这样用户能一眼看出「这个列表属于哪个节点」。
         */
        openNodeView({ id, title } = {}) {
            if (!id) return;
            this.currentNote = null;
            this.selectedId = '';
            this.activeFolder = id;
            this.previewNode = { id: String(id), title: String(title || '') };
        },
        closeNodeView() {
            const backId = this.previewNode?.id || '';
            this.previewNode = null;
            /*
             * 移动端：右栏只有一屏，返回 = 回节点树（否则会先进到该节点的编辑页，
             * 还要再点一次顶栏的「返回目录」，多一步）。
             * 桌面端：左右栏并存，返回 = 重新打开这个节点本身。
             */
            if (this.isMobile) {
                this.backToTree();
                return;
            }
            if (backId) this.openNote(backId);
        },
        /** 列表里的文档被移动 / 删除后，树上的计数与结构要跟着变 */
        onPreviewChanged() {
            this.refreshTree();
        },
        /** 打开新建类型弹窗；parentId 非空 = 在该节点下建子笔记 */
        openCreateDialog(parentId) {
            this.createParentId = typeof parentId === 'string' && parentId && !parentId.startsWith('__') ? parentId : '';
            this.createDlgVisible = true;
        },
        /**
         * v1.3.9.1（需求）：某文档节点下新建子文档 → 直接创建同类型文档，不弹类型选择页。
         * parentId 与 docType 由树节点带过来；后端 createNode 也会以父节点 docType
         * 再覆盖一次（双保险，避免旧缓存节点没带类型时建错分类）。
         */
        async onCreateChild(payload) {
            const p = typeof payload === 'string' ? { id: payload, docType: '' } : (payload || {});
            const parentId = String(p.id || '');
            if (!parentId) return;
            /*
             * v1.4.1.7（需求：新建子级后要切到新建的编辑页）
             * 移动端节点树是盖在编辑器上的抽屉：建完不收起，用户看到的还是树，
             * 会以为「没有跳过去」。这里先收起抽屉，再把新记事打开。
             */
            this.treeDrawer = false;
            this.createParentId = parentId;
            this.createDlgVisible = false;
            try {
                const r = await apiCreateNode({ type: String(p.docType || 'note'), parentId });
                await this.onMemoCreated(r);
            } catch (e) {
                ElMessage.error(memoError(e).message || this.$t('memo.saveFail'));
            }
        },
        /**
         * 创建成功（v1.3.9.1：创建逻辑收进 MemoCreateTypeDialog，这里只负责落地）：
         * 重载节点树、展开祖先链、打开新文档。
         */
        async onMemoCreated(r) {
            if (!r?.id) return;
            /* v1.4.1.7：新建完成后一定落在新记事的编辑页（移动端同时收起抽屉） */
            this.treeDrawer = false;
            await this.$refs.tree?.reload?.();
            this.$refs.tree?.revealNode?.(r.id);
            await this.openNote(r.id);
        },
        /**
         * 树发生变化（改名 / 拖拽 / 删除）：
         * 只要「当前打开的笔记已经不在树上」，就把编辑器清掉 —— 覆盖三种情况：
         * 删的是它自己、删的是它的祖先、它被拖到别的分支后重新加载失败。
         * 继续编辑一篇已经进回收站的笔记，下一次自动保存会写回一条 deleted 记录。
         */
        onTreeChanged() {
            if (!this.selectedId) return;
            const ids = new Set((this.folders || []).map((n) => n.id));
            if (!ids.has(this.selectedId)) this.backToTree();
        },
        onTrashChanged() {
            this.$refs.tree?.reload?.();
        },
        onSaved(patch) {
            if (this.currentNote) {
                this.currentNote.title = patch.title;
                // 保存成功后同步 version，避免下一次自动保存又被判成冲突
                this.currentNote.version = patch.version;
            }
            // v1.3.9：标题 / 字数变了，树上要跟着更新
            this.$refs.tree?.reload?.();
        },
        onListChanged(payload) {
            if (payload?.removed && payload.removed === this.selectedId) {
                this.currentNote = null;
                this.selectedId = '';
            }
        },

        // ---------------- 编辑器设置 ----------------

        restoreTreeWidth() {
            try {
                const raw = Number(localStorage.getItem('gohub_memo_tree_width'));
                if (raw && raw >= 160 && raw <= 420) this.treeWidth = Math.round(raw);
            } catch (e) {
                /* 忽略 */
            }
        },
        async loadSettings() {
            try {
                const res = await axios.get('/api/notes/settings', { params: { instanceId: this.instanceId } });
                const editor = res?.data?.data?.editor || {};
                const lines = Array.isArray(editor.toolbarLines) && editor.toolbarLines.length
                    ? editor.toolbarLines.map((x) => String(x || ''))
                    : DEFAULT_TOOLBAR_LINES.slice();
                this.editorSettings = {
                    toolbarLines: lines,
                    blockIds: editor.blockIds === true,
                    theme: editor.theme === 'light' || editor.theme === 'dark' ? editor.theme : 'auto',
                    /*
                     * v1.4.1.7（需求：清空光标工具栏配置后不自动填充工具）
                     * 后端区分「从没配置过」与「显式清空」：前者回来就是默认那一行，
                     * 后者回来是空数组。旧代码只判 length，把空数组也当成「没配置」，
                     * 于是清空保存、刷新之后又冒出一整排工具 —— 用户永远关不掉光标栏。
                     * 现在只认「不是数组」这一种情况才回落默认值。
                     */
                    inputLines: Array.isArray(editor.inputLines)
                        ? editor.inputLines.map((x) => String(x || ''))
                        : [DEFAULT_INPUT_TOOLS],
                    slashLines: Array.isArray(editor.slashLines) ? editor.slashLines.map((x) => String(x || '')) : [],
                    rightClickLines: Array.isArray(editor.rightClickLines) ? editor.rightClickLines.map((x) => String(x || '')) : [],
                    selectionLines: Array.isArray(editor.selectionLines) ? editor.selectionLines.map((x) => String(x || '')) : [],
                    selectImageLines: Array.isArray(editor.selectImageLines) ? editor.selectImageLines.map((x) => String(x || '')) : [],
                    selectVideoLines: Array.isArray(editor.selectVideoLines) ? editor.selectVideoLines.map((x) => String(x || '')) : [],
                    selectAudioLines: Array.isArray(editor.selectAudioLines) ? editor.selectAudioLines.map((x) => String(x || '')) : [],
                    selectFileLines: Array.isArray(editor.selectFileLines) ? editor.selectFileLines.map((x) => String(x || '')) : [],
                    historyInterval: Number(editor.historyInterval) > 0 ? Number(editor.historyInterval) : 3,
                    // v1.4.1：回车插入实体换行（漏掉这一行，编辑器读到的永远是 undefined → 开关不生效）
                    hardBreakOnEnter: editor.hardBreakOnEnter === true,
                    // v1.3.1.2：样式（后端已归一）
                    styles: {
                        h1: Number(editor?.styles?.h1) || 1.75,
                        h2: Number(editor?.styles?.h2) || 1.45,
                        h3: Number(editor?.styles?.h3) || 1.24,
                        h4: Number(editor?.styles?.h4) || 1.1,
                        h5: Number(editor?.styles?.h5) || 1,
                        h6: Number(editor?.styles?.h6) || 0.94,
                        lineHeight: Number(editor?.styles?.lineHeight) || 1.75,
                        /* v1.4.1.8：普通文本 / 代码块默认字号（px） */
                        textSize: Number(editor?.styles?.textSize) || 18,
                        codeSize: Number(editor?.styles?.codeSize) || 13,
                        customCss: String(editor?.styles?.customCss || DEFAULT_CUSTOM_CSS),
                        // v1.4.1：编辑区背景色（空 = 出厂默认）
                        bgColor: String(editor?.styles?.bgColor || ''),
                    },
                    // v1.3.1.2：吸附配置（后端已归一并保证结构完整，这里再兜一层）
                    sticky: {
                        pc: {
                            toolbar: !!editor?.sticky?.pc?.toolbar,
                            title: !!editor?.sticky?.pc?.title,
                        },
                        m: {
                            toolbar: !!editor?.sticky?.m?.toolbar,
                            title: !!editor?.sticky?.m?.title,
                        },
                    },
                };
            } catch (e) {
                // 读不到就用默认值，不打扰用户
                this.editorSettings = {
                    toolbarLines: DEFAULT_TOOLBAR_LINES.slice(),
                    blockIds: false,
                    theme: 'auto',
                    inputLines: [DEFAULT_INPUT_TOOLS],
                    slashLines: [],
                    rightClickLines: [],
                    selectionLines: [],
                    selectImageLines: [],
                    selectVideoLines: [],
                    selectAudioLines: [],
                    selectFileLines: [],
                    historyInterval: 3,
                    styles: { h1: 1.75, h2: 1.45, h3: 1.24, h4: 1.1, h5: 1, h6: 0.94, lineHeight: 1.75, textSize: 18, codeSize: 14, customCss: DEFAULT_CUSTOM_CSS },
                    sticky: {
                        pc: { toolbar: false, title: false },
                        m: { toolbar: false, title: false },
                    },
                };
            }
            // v1.3.3.3：设置到位后立刻应用配色模式（黑夜/白天 = 全局那一套配色）
            this.applyPageTheme();
        },
        /** v1.3.3：拖动目录栏右边框改宽度 */
        startTreeResize(e) {
            const startX = e.clientX || 0;
            const startW = this.treeWidth;
            const move = (ev) => {
                const dx = (ev.clientX || 0) - startX;
                this.treeWidth = Math.round(Math.min(420, Math.max(160, startW + dx)));
            };
            const up = () => {
                document.removeEventListener('pointermove', move, true);
                document.removeEventListener('pointerup', up, true);
                document.body.classList.remove('is-col-resizing');
                try {
                    localStorage.setItem('gohub_memo_tree_width', String(this.treeWidth));
                } catch (err) {
                    /* 隐私模式忽略 */
                }
            };
            document.body.classList.add('is-col-resizing');
            document.addEventListener('pointermove', move, true);
            document.addEventListener('pointerup', up, true);
        },
        /**
         * v1.3.9：中间列表栏已移除，原来的列宽拖动一并去掉。
         * 现在只剩「树 + 编辑器」两栏，树宽沿用 v1.3.3 的 save/restore。
         */
        openSettings() {
            this.settingsDraft = {
                toolbar: this.editorSettings.toolbarLines.join('\n'),
                blockIds: this.editorSettings.blockIds,
                theme: this.editorSettings.theme || 'auto',
                inputTools: (this.editorSettings.inputLines || []).join('\n'),
                slashTools: (this.editorSettings.slashLines || []).join('\n'),
                rightClickTools: (this.editorSettings.rightClickLines || []).join('\n'),
                selectionTools: (this.editorSettings.selectionLines || []).join('\n'),
                historyInterval: this.editorSettings.historyInterval || 3,
                hardBreakOnEnter: this.editorSettings.hardBreakOnEnter === true,
                customCss: String(this.editorSettings.styles?.customCss || ''),
                bgColor: String(this.editorSettings.styles?.bgColor || ''),
                styles: JSON.parse(JSON.stringify(this.editorSettings.styles || {
                    h1: 1.75, h2: 1.45, h3: 1.24, h4: 1.1, h5: 1, h6: 0.94, lineHeight: 1.75, textSize: 18, codeSize: 14, customCss: DEFAULT_CUSTOM_CSS,
                })),
                // 深拷贝：弹窗里改开关不能立刻影响编辑器，点「确定」才生效
                sticky: JSON.parse(JSON.stringify(this.editorSettings.sticky || DEFAULT_STICKY)),
            };
            this.settingsVisible = true;
        },
        /** v1.3.2：点工具名 → 复制，并在列表下方回显 */
        /**
         * v1.3.3.3（需求）：工具名 → 中文名称。
         * 大多数工具名就是 `memo.tool` + 首字母大写（toolBold / toolPasteEscaped…），
         * 少数历史命名不一致的单独列出来，避免为了显示一个名字去改一整套 i18n 键。
         */
        tokenLabel(tk) {
            const key = `memo.tool${tk.charAt(0).toUpperCase()}${tk.slice(1)}`;
            if (this.$te(key)) return this.$t(key);
            const alias = {
                bulletList: 'memo.toolBullet',
                orderedList: 'memo.toolOrdered',
                taskList: 'memo.toolTask',
                blockquote: 'memo.toolQuote',
                hardBreak: 'memo.toolLineBreak',
                tableAddRow: 'memo.tblAddRow',
                tableAddCol: 'memo.tblAddCol',
                tableDelRow: 'memo.tblDelRow',
                tableDelCol: 'memo.tblDelCol',
                tableMerge: 'memo.tblMerge',
                tableSplit: 'memo.tblSplit',
                tableDelete: 'memo.tblDelete',
                tableAddRowBefore: 'memo.tblAddRowBefore',
                tableAddColBefore: 'memo.tblAddColBefore',
                // v1.3.4：新提取出来的独立工具
                fontSize: 'memo.bubFontSize',
                textColor: 'memo.bubColor',
                publish: 'memo.publishToMoment',
                subDoc: 'memo.subDoc',
                listConvert: 'memo.toolListConvert',
                imgSizeCycle: 'memo.toolImgSize',
                mediaPreview: 'memo.toolMediaPreview',
                mediaDetail: 'memo.toolFileDetail',
                deleteNode: 'memo.ctxDelete',
            };
            return alias[tk] && this.$te(alias[tk]) ? this.$t(alias[tk]) : tk;
        },
        async copyToken(name) {
            const text = String(name || '');
            if (!text) return;
            try {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    await navigator.clipboard.writeText(text);
                } else {
                    const ta = document.createElement('textarea');
                    ta.value = text;
                    ta.style.position = 'fixed';
                    ta.style.opacity = '0';
                    document.body.appendChild(ta);
                    ta.select();
                    document.execCommand('copy');
                    document.body.removeChild(ta);
                }
                // v1.3.3.3（需求）：点击也要能看见功能名 —— 回显带上中文名称
                const label = this.tokenLabel(text);
                this.copiedTool = label && label !== text ? `${text}（${label}）` : text;
            } catch (e) {
                const label = this.tokenLabel(text);
                this.copiedTool = label && label !== text ? `${text}（${label}）` : text;
            }
        },
        async saveSettings() {
            /* v1.3.7：不再截断行数（后端也已取消限制） */
            const lines = String(this.settingsDraft.toolbar || '')
                .split('\n')
                .map((l) => l.trim())
                .filter(Boolean);
            this.settingsSaving = true;
            const splitLines = (v) => String(v || '').split('\n').map((x) => x.trim()).filter(Boolean);
            const editor = {
                // v1.4.1：以现有设置为底，面板里没暴露的字段原样保留
                ...this.editorSettings,
                toolbarLines: lines.length ? lines : DEFAULT_TOOLBAR_LINES.slice(),
                blockIds: !!this.settingsDraft.blockIds,
                theme: ['auto', 'light', 'dark'].includes(this.settingsDraft.theme) ? this.settingsDraft.theme : 'auto',
                inputLines: splitLines(this.settingsDraft.inputTools).slice(0, 8),
                slashLines: splitLines(this.settingsDraft.slashTools).slice(0, 12),
                rightClickLines: splitLines(this.settingsDraft.rightClickTools).slice(0, 12),
                selectionLines: splitLines(this.settingsDraft.selectionTools).slice(0, 12),
                historyInterval: Math.min(120, Math.max(1, Number(this.settingsDraft.historyInterval) || 3)),
                hardBreakOnEnter: !!this.settingsDraft.hardBreakOnEnter,
                styles: {
                    ...JSON.parse(JSON.stringify(this.settingsDraft.styles || {
                        h1: 1.75, h2: 1.45, h3: 1.24, h4: 1.1, h5: 1, h6: 0.94, lineHeight: 1.75, textSize: 18, codeSize: 14, customCss: '',
                    })),
                    // v1.3.2：CSS 在草稿里是顶层字段，落库要挂回 styles 下
                    customCss: String(this.settingsDraft.customCss || ''),
                    // v1.4.1：编辑区背景色（空串 = 出厂默认）
                    bgColor: String(this.settingsDraft.bgColor || ''),
                },
                sticky: JSON.parse(JSON.stringify(this.settingsDraft.sticky || {
                    pc: { toolbar: false, title: false },
                    m: { toolbar: false, title: false },
                })),
            };
            try {
                await axios.put('/api/notes/settings', {
                    instanceId: this.instanceId,
                    editor,
                });
                this.editorSettings = { ...editor };
                this.settingsVisible = false;
                // v1.3.3.3：保存后立刻生效（不必刷新页面）
                this.applyPageTheme();
                ElMessage.success(this.$t('memo.settingsSaved'));
            } catch (e) {
                ElMessage.error(e?.response?.data?.message || this.$t('memo.saveFail'));
            } finally {
                this.settingsSaving = false;
            }
        },
    },
};
</script>

<style scoped>
/* v1.3.3.3：移动端目录抽屉的内层容器要撑满，否则目录树滚不到底 */
.memo-tree-drawer-body {
    height: 100%;
    display: flex;
    flex-direction: column;
    min-height: 0;
}
.memo-page {
    display: flex;
    flex-direction: column;
    height: 100vh;
    height: 100dvh;
    background: var(--el-bg-color-page);
    overflow: hidden;
    /* v1.3.3.3（需求）：整页同样不参与滚动链，避免把底层背景拖出来 */
    overscroll-behavior: none;
}
.memo-topbar {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 14px;
    background: var(--el-bg-color);
    border-bottom: 1px solid var(--el-border-color-lighter);
}
/* ── 配色模式（v1.3.3.3 重做） ─────────────────────────────────────
   上一版在这里抄了一份「深色变量」，色值和全局深色（html.dark）对不上，
   于是切到黑夜模式时整页偏蓝黑、反差色难看。
   现在改成 applyPageTheme() 直接切换 html.dark —— 与「跟随全局」时的深色
   完全同一套变量，只在本页停留期间生效，离开即还原。
   这里只保留类名（供需要时定位），不再覆盖任何变量。 */

/* ── v1.3.1.1：顶栏随滚动显隐（下滑收起，上滑展开） ───────────── */
.memo-topbar {
    /*
     * v1.3.1.2（需求：左上角页面切换按钮层级不够、被遮挡）
     *
     * 上一版用 `overflow: hidden` + `max-height` 收起顶栏，副作用是把页面切换的
     * 下拉面板一起裁掉了 —— 面板是绝对定位、要溢出顶栏往下展开，于是被裁成一条缝，
     * 看起来就是「层级不够、被下面的列表盖住」。
     *
     * 现在改成用**负 margin 上移**收起：不需要裁剪，面板可以正常溢出；
     * 顶栏本身加 position/z-index，保证面板压在目录栏与列表栏之上。
     */
    position: relative;
    z-index: 60;
    overflow: visible;
    /*
     * v1.3.9.1（需求：吸附显隐的动作柔和流畅一些）：
     * 收起 / 展开用缓出曲线，不再是 0.22s ease 的生硬一跳。
     * v1.3.9.3（需求：过渡有点长 —— 滚动好一会顶栏才开始收）：
     * 收到 0.18s；配合下面的「起手阈值」调小，滚动一起手就跟着走。
     */
    transition: margin-top 0.18s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.14s linear;
}
.memo-page.is-topbar-hidden .memo-topbar {
    /*
     * v1.3.3.3（需求：顶栏收起后顶部残留一条间隔行）
     *
     * 原来写死 -55px。顶栏真实高度随「页面切换下拉」的字体、内边距、边框变化，
     * 一旦实测不是 55（比如 56），往上推 55 就正好留下 1px 的顶栏底色/边框 ——
     * 肉眼就是顶上一道细线。现在高度由 JS 量出来写进 --memo-tb-h，推的距离永远精确。
     */
    margin-top: calc(-1 * var(--memo-tb-h, 55px) - 1px);
    opacity: 0;
    pointer-events: none;
}

/* ── 页面切换下拉里的「切换实例」条目（与瞬间管理页 / 图床管理页同款） ── */
.memo-page :deep(.page-option-sep) {
    flex: 0 0 auto;
    height: 1px;
    margin: 6px 4px;
    background: var(--el-border-color-lighter);
    opacity: 0.9;
}
.memo-page :deep(.admin-page-instance-option) {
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
.memo-page :deep(.admin-page-instance-option:hover) {
    color: var(--el-color-primary);
}
.memo-page :deep(.admin-page-instance-seq) {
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
.memo-page :deep(.admin-page-instance-icon) {
    font-size: 13px;
    opacity: 0.75;
}

.memo-topbar-right {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 4px;
}
.memo-icon-btn {
    width: 30px;
    height: 30px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--el-text-color-regular);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 13px;
}
.memo-icon-btn:hover {
    background: var(--el-fill-color);
    color: var(--el-color-primary);
}
/* v1.3.9.3：移动端「返回目录」用自绘的目录树图标，尺寸对齐其它顶栏图标 */
.memo-back-tree-icon {
    width: 17px;
    height: 17px;
    display: block;
}
.memo-cols {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    gap: 1px;
    background: var(--el-border-color-lighter);
}
.memo-col {
    background: var(--el-bg-color);
    min-height: 0;
    overflow: hidden;
}
.memo-col-tree {
    position: relative;
    /* v1.3.3：宽度由 treeWidth 行内样式覆盖，这里只是首帧兜底 */
    flex: 0 0 210px;
    max-width: 210px;
}
.memo-tree-resizer {
    position: absolute;
    top: 0;
    /* v1.3.3.2：整条热区放在列内（原来 right:-3px 有一半被 .memo-col 的 overflow 裁掉，
       只剩 3px 能抓，拖起来很难命中） */
    right: 0;
    width: 6px;
    height: 100%;
    z-index: 5;
    cursor: col-resize;
    background: transparent;
}
.memo-tree-resizer:hover {
    background: var(--el-color-primary-light-7);
}
:global(body.is-col-resizing) {
    cursor: col-resize;
    user-select: none;
}
.memo-col-list {
    position: relative;
    flex: 0 0 280px;
    max-width: 280px;
    border-left: 1px solid var(--el-border-color-lighter);
}
/* v1.3.3.2：列表栏右边框可拖（与目录栏同一套观感） */
.memo-list-resizer {
    position: absolute;
    top: 0;
    right: 0;
    width: 6px;
    height: 100%;
    z-index: 5;
    cursor: col-resize;
    background: transparent;
}
.memo-list-resizer:hover {
    background: var(--el-color-primary-light-7);
}
.memo-col-editor {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
}
.memo-blank {
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    color: var(--el-text-color-secondary);
}
.memo-blank-icon {
    font-size: 30px;
    opacity: 0.4;
}
/* v1.4.1.7：深链首开时的加载占位（与空态同尺寸，切过去不会跳动） */
.memo-boot-loading {
    width: 100%;
    height: 120px;
}
.memo-blank-title {
    margin: 0;
    font-size: 13px;
}
.memo-blank-btn {
    padding: 6px 14px;
    border: none;
    border-radius: 6px;
    background: var(--el-color-primary);
    color: #fff;
    font-size: 13px;
    cursor: pointer;
}
/*
 * v1.4.1.9（需求）：桌面端空态的「全部笔记」列表。
 * .memo-blank 本来是居中空态，这里改成上对齐、整列拉伸，
 * 让 MemoBrowsePanel（自带滚动）占满右栏剩余高度。
 */
.memo-home {
    align-items: stretch;
    justify-content: flex-start;
    gap: 0;
    min-height: 0;
    overflow: hidden;
    text-align: left;
}
.memo-home-head {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 12px 16px 6px;
}
.memo-home-title {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--el-text-color-primary);
}
.memo-home-head .memo-blank-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 12px;
    font-size: 12.5px;
}
/*
 * v1.3.9.1：新建节点类型选择弹窗抽成公共组件 MemoCreateTypeDialog，
 * memo-create-* 样式随组件走（scoped 无法跨组件命中），这里不再保留。
 *
 * v1.3.9.1（需求）：「添加记事」按钮 —— 样式与「我的发布」页的「发布瞬间」
 * 同一套（主色背景、图标 + 文字；移动端只留图标）。
 */
.memo-publish-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 30px;
    padding: 0 14px;
    box-sizing: border-box;
    border: none;
    border-radius: 9px;
    background: var(--el-color-primary);
    color: #fff;
    font-size: 13px;
    font-weight: 600;
    font-family: inherit;
    line-height: 1;
    cursor: pointer;
    white-space: nowrap;
    flex: 0 0 auto;
    transition: filter 0.15s ease;
}
.memo-publish-btn:hover {
    filter: brightness(1.08);
}
.memo-publish-icon {
    font-size: 12px;
}
@media (max-width: 768px) {
    /* 手机上只留图标，避免把顶栏撑爆（与「发布瞬间」同一口径） */
    .memo-publish-text {
        display: none;
    }
    .memo-publish-btn {
        padding: 0 10px;
    }
}


/* 移动端：树与编辑器互斥铺满（v1.3.9：中间列表栏已移除，树改成主视图） */
.memo-page.is-mobile .memo-cols {
    display: block;
}
.memo-page.is-mobile .memo-col-tree,
.memo-page.is-mobile .memo-col-editor {
    max-width: none;
    width: 100%;
    height: 100%;
    border-left: none;
}
/*
 * v1.4.1.1（需求）：移动端「打开节点树」—— 从左侧边缘滑出，高 100%，
 * 点遮罩或选中节点即收起。
 * v1.4.1.7（需求）：宽度 94% → 92%。
 * v1.4.1.14（需求）：层级抬到 6000 —— 编辑器的工具栏 / 光标工具条 / 选中工具条 /
 * 列表条 / 标题条 / 右键菜单分别在 2500~3550，节点树抽屉必须在它们之上。
 */
.memo-page.is-mobile .memo-col-tree.is-drawer {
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
    animation: memo-tree-slide-in 0.22s ease-out;
}
@keyframes memo-tree-slide-in {
    from {
        transform: translateX(-100%);
    }
    to {
        transform: translateX(0);
    }
}
.memo-tree-mask {
    position: fixed;
    inset: 0;
    /* v1.4.1.14：遮罩与抽屉一起抬到编辑器浮层之上（抽屉 6000 / 遮罩 5990） */
    z-index: 5990;
    background: rgba(0, 0, 0, 0.42);
    animation: memo-tree-mask-in 0.22s ease-out;
}
@keyframes memo-tree-mask-in {
    from {
        opacity: 0;
    }
    to {
        opacity: 1;
    }
}
/* v1.3.9.1：移动端进入回收站时的顶部返回栏 */
.memo-trash-bar {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 10px;
    border-bottom: 1px solid var(--el-border-color-lighter);
    background: var(--el-bg-color);
}
.memo-trash-back {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 8px;
    border: none;
    border-radius: 6px;
    background: var(--el-fill-color);
    color: var(--el-text-color-regular);
    font-family: inherit;
    font-size: 12.5px;
    cursor: pointer;
}
.memo-trash-back:hover {
    color: var(--el-color-primary);
    background: var(--el-color-primary-light-9);
}
.memo-trash-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--el-text-color-primary);
}
/* v1.3.9.3：节点「查看节点」——右栏整块换成子级文档列表（版式同回收站） */
.memo-node-view {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
}
.memo-node-view-bar {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 10px;
    border-bottom: 1px solid var(--el-border-color-lighter);
    background: var(--el-bg-color);
}
/* 列表要吃掉标题栏之外的剩余高度（.ml-root 自己写的是 height:100%，在 flex 列里会多出一行） */
.memo-node-view :deep(.ml-root) {
    flex: 1 1 auto;
    height: auto;
    min-height: 0;
}
.memo-mobile-bar {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 8px;
    border-bottom: 1px solid var(--el-border-color-lighter);
}
.memo-mobile-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--el-text-color-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 设置弹窗 */
.ms-field {
    margin-bottom: 18px;
}
.ms-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
}
/*
 * v1.4.1.9（需求）：编辑器设置里的两个字号输入框在手机上加长。
 * 弹窗在手机上只有 94vw 宽，140px 的数字框太短；改成标签一行、输入框整行。
 */
.ms-num {
    width: 140px;
    flex: 0 0 auto;
}
@media (max-width: 768px) {
    .ms-row {
        flex-direction: column;
        align-items: stretch;
        gap: 8px;
    }
    .ms-num {
        width: 100% !important;
    }
}
.ms-label {
    display: block;
    font-size: 13px;
    font-weight: 600;
    color: var(--el-text-color-primary);
    margin-bottom: 4px;
}
.ms-tip {
    margin: 0 0 6px;
    font-size: 12px;
    line-height: 1.6;
    color: var(--el-text-color-secondary);
}
/* v1.3.1.2：标题 / 正文样式网格 */
.ms-style-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
}
.ms-style-item {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12.5px;
    color: var(--el-text-color-regular);
}
.ms-style-item > span {
    flex: 0 0 34px;
}
.ms-style-item :deep(.el-input-number) {
    flex: 1 1 auto;
    width: 100%;
}

/* v1.3.1.2：吸附开关表格（3 行 × PC / 移动端 两列） */
.ms-color-pick {
    display: flex;
    align-items: center;
    gap: 8px;
}
.ms-color-reset {
    border: none;
    background: transparent;
    color: var(--el-color-primary);
    font-size: 12px;
    cursor: pointer;
    padding: 0;
}
.ms-sticky-table {
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 8px;
    overflow: hidden;
}
.ms-sticky-head,
.ms-sticky-row {
    display: grid;
    grid-template-columns: 1fr 72px 72px;
    align-items: center;
    gap: 8px;
    padding: 6px 10px;
    font-size: 12.5px;
}
.ms-sticky-head {
    background: var(--el-fill-color-light);
    color: var(--el-text-color-secondary);
    font-size: 12px;
    text-align: center;
}
.ms-sticky-head > span:first-child {
    text-align: left;
}
.ms-sticky-row + .ms-sticky-row {
    border-top: 1px solid var(--el-border-color-lighter);
}
.ms-sticky-name {
    color: var(--el-text-color-regular);
}
.ms-sticky-row :deep(.el-switch) {
    justify-self: center;
}

/* v1.3.1.2：吸附开关表格（3 行 × PC / 移动端 两列） */
.ms-sticky-table {
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 8px;
    overflow: hidden;
}
.ms-sticky-head,
.ms-sticky-row {
    display: grid;
    grid-template-columns: 1fr 72px 72px;
    align-items: center;
    gap: 8px;
    padding: 6px 10px;
    font-size: 12.5px;
}
.ms-sticky-head {
    background: var(--el-fill-color-light);
    color: var(--el-text-color-secondary);
    font-size: 12px;
    text-align: center;
}
.ms-sticky-head > span:first-child {
    text-align: left;
}
.ms-sticky-row + .ms-sticky-row {
    border-top: 1px solid var(--el-border-color-lighter);
}
.ms-sticky-name {
    color: var(--el-text-color-regular);
}
.ms-sticky-row :deep(.el-switch) {
    justify-self: center;
}

.ms-textarea {
    width: 100%;
    box-sizing: border-box;
    padding: 8px 10px;
    border: 1px solid var(--el-border-color);
    border-radius: 6px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12.5px;
    line-height: 1.7;
    color: var(--el-text-color-primary);
    background: var(--el-fill-color-blank);
    outline: none;
    resize: vertical;
}
.ms-textarea:focus {
    border-color: var(--el-color-primary);
}
.ms-avail code {
    font-size: 11px;
    word-break: break-all;
    opacity: 0.85;
}

/* v1.3.2：可用工具改成可点击的 chip，点一下就复制 */
.ms-token-list {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    max-height: 132px;
    overflow-y: auto;
    padding: 6px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 6px;
    background: var(--el-fill-color-lighter);
}
.ms-token {
    padding: 2px 7px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 5px;
    background: var(--el-bg-color);
    color: var(--el-text-color-regular);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 11.5px;
    line-height: 1.6;
    cursor: pointer;
}
.ms-token:hover {
    border-color: var(--el-color-primary);
    color: var(--el-color-primary);
}
.ms-copied {
    margin: 6px 0 0;
    font-size: 11.5px;
    color: var(--el-text-color-secondary);
}
.ms-css-textarea {
    min-height: 120px;
    line-height: 1.6;
}

/*
 * v1.3.5.1（需求）：切换实例后，左上角「页面切换」按钮上显示实例序号，
 * 与「我的发布页」(/post) 完全同款 —— 同一套 --instance-seq 变量 + ::after，
 * 桌面端跟在名称后面，移动端按钮太窄则悬浮在图标左上方。
 */
.memo-page.has-instance-badge :deep(.page-option.is-current .page-switcher-title::after) {
    content: var(--instance-seq, "");
    margin-left: 4px;
    font-size: 0.72em;
    font-weight: 700;
    line-height: 1;
    color: var(--tabs-switcher-accent-color, var(--el-color-primary));
    vertical-align: 1px;
}

@media (max-width: 768px) {
    .memo-page.has-instance-badge :deep(.page-option.is-current) {
        position: relative;
    }

    .memo-page.has-instance-badge :deep(.page-option.is-current .page-switcher-title::after) {
        content: none;
    }

    .memo-page.has-instance-badge :deep(.page-option.is-current::after) {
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
