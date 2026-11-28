<template>
    <!--
        v1.3.5.10 登记流水账（/post → 登记类目）
        ----------------------------------------------------------------------------
        以「流水账」方式按发生时间倒序显示；支持按条目 / 标签 / 时间范围 / 关键词筛选。
        卡片结构与瞬间内容区对齐：
          · 时间行 → 条目行（@条目 + 上次金额 / 天数）→ 标题 → 详情（超出显示「全文」）
            → 附件缩略图（超出一行显示 +N，点开系统灯箱）→ 标签行（行末「更多」菜单）；
          · 编辑 / 删除收进「更多」菜单，不再常驻两个按钮。
    -->
    <section class="reg-panel">
        <div class="reg-toolbar">
            <el-select
                v-model="filterTracker"
                size="small"
                clearable
                filterable
                class="reg-filter-marker"
                :placeholder="$t('reg.allMarkers')"
            >
                <el-option v-for="t in trackers" :key="t.id" :label="t.name" :value="t.name">
                    <span class="reg-opt-name">{{ t.name }}</span>
                    <span class="reg-opt-count">{{ t.count }}</span>
                </el-option>
            </el-select>
            <!-- v1.3.5.10：标签筛选入口（后端早就支持 tag 参数，一直没接界面） -->
            <el-select
                v-model="filterTag"
                size="small"
                clearable
                filterable
                class="reg-filter-tag"
                :placeholder="$t('reg.legendTagsPh')"
            >
                <el-option v-for="t in tagOptions" :key="t" :label="t" :value="t" />
            </el-select>
            <el-select v-model="range" size="small" class="reg-filter-range">
                <el-option :label="$t('reg.rangeAll')" value="all" />
                <el-option :label="$t('reg.rangeMonth')" value="month" />
                <el-option :label="$t('reg.rangeYear')" value="year" />
            </el-select>
            <el-input
                v-model="keyword"
                size="small"
                clearable
                class="reg-filter-kw"
                :placeholder="$t('reg.searchPh')"
                @keyup.enter="reload(1)"
            >
                <template #prefix><font-awesome-icon icon="search" class="reg-kw-icon" /></template>
            </el-input>
            <!-- v1.3.7：刷新按钮移除（顶栏已有刷新，避免重复） -->
            <!-- v1.3.6：导入 / 下载模板移除，原位置改为导出当前实例的登记数据 -->
            <el-button v-if="!trashMode" size="small" :loading="exporting" @click="exportCsv">
                <font-awesome-icon icon="download" class="reg-add-icon" />{{ $t('reg.export') }}
            </el-button>
        </div>

        <div v-if="trashMode" class="reg-trash-banner" role="status">
            <font-awesome-icon icon="trash-alt" class="reg-trash-icon" />
            <span>{{ $t('reg.trashBanner') }}</span>
        </div>

        <div v-loading="loading" class="reg-list">
            <div v-if="!loading && !list.length" class="reg-empty">
                <font-awesome-icon icon="clipboard-list" class="reg-empty-icon" />
                <p>{{ $t('reg.empty') }}</p>
            </div>
            <article v-for="item in list" :key="item.id" class="reg-item">
                <div class="reg-item-main">
                    <div class="reg-item-head">
                        <span class="reg-item-time">{{ fmtTime(item.occurredAt) }}</span>
                        <!-- v1.4.1.12（需求）：时间项后面加载登记类型（流水 / 存量 / 计数 / 时长 / 比值 / 单价） -->
                        <span class="reg-item-type">{{ typeShort(item) }}</span>
                        <!--
                            v1.4.1.13（需求）：位置从首行拆出来，单独占「时间」的下一行
                            （所有终端一致；以前只在移动端靠 flex order 换行）。
                        -->
                        <!--
                            v1.4.1.11（需求）：标记从首行移到「条目」的下一行（见下方 markline），
                            此处只保留时间 / 类型 / 数值 / 时长 / 条件结果。
                        -->
                        <!--
                            v1.4.1.4（需求）：数值改成可点击 —— 点开看「默认数值 + 全部子清单组 + 合计」。
                            v1.4.1.12（需求）：类型是「时长」时不显示数值项（它本身只算时长），
                            直接显示时长；其余类型有截止时间时，数值后面跟「| 时长」。
                        -->
                        <button
                            v-if="!isDurationItem(item)"
                            type="button"
                            class="reg-item-amount"
                            :class="amountClass(item)"
                            :title="$t('reg.subDetailOpen')"
                            @click.stop="openBreakdown(item)"
                        >{{ fmtAmount(item) }}</button>
                        <span v-if="showDuration(item)" class="reg-item-duration">
                            <em v-if="!isDurationItem(item)" class="reg-item-pipe">|</em>
                            <!--
                                v1.4.1.14（需求）：时长结果改成可点击 ——
                                点开看这一条的截止时间 / 起始时间（没有起始时间就用发生时间）。
                            -->
                            <button
                                type="button"
                                class="reg-item-duration-btn"
                                :title="$t('reg.durationDetailOpen')"
                                @click.stop="openDuration(item)"
                            >{{ durationText(item) }}</button>
                        </span>
                        <!--
                            v1.4.1.3（需求）：条件判断的结果放在数值后面 —— 它在卡片上是一条
                            「结论」，与时间 / 地点 / 数值同属首行的摘要信息；放在标题或详情里
                            会被长文本挤掉，放在标签行又太靠下，扫一眼看不到。
                            v1.4.1.9（需求）：结果值改为可点击，点开看「命中的是哪一组条件」。
                        -->
                        <button
                            v-if="item.verdict"
                            type="button"
                            class="reg-item-verdict"
                            :title="$t('reg.condDetailOpen')"
                            @click.stop="openVerdict(item)"
                        >
                            {{ item.verdict }}
                        </button>
                    </div>

                    <!-- v1.4.1.13（需求）：位置独占「时间」的下一行 -->
                    <div v-if="item.placeName" class="reg-item-placeline">
                        <span class="reg-item-place">
                            <font-awesome-icon icon="location-dot" />{{ item.placeName }}
                        </span>
                    </div>

                    <!-- v1.3.5.10：条目挪到时间行的下一行，并带上「上次 … / … 天前」 -->
                    <!-- v1.3.6：点条目前往 /reg?tracker=条目名（新标签页）；不加粗 -->
                    <div class="reg-item-sub">
                        <a
                            v-if="!trashMode"
                            class="reg-item-marker"
                            :href="regUrl(item)"
                            target="_blank"
                            rel="noopener"
                        >@{{ item.trackerName }}</a>
                        <span v-else class="reg-item-marker">@{{ item.trackerName }}</span>
                        <span v-if="!trashMode && item.prev" class="reg-item-prev">
                            ({{ $t('reg.lastTime', { amount: fmtPrev(item), days: prevDays(item) }) }})
                        </span>
                    </div>

                    <!-- v1.4.1.12（需求）：标题整项隐藏（reg_entries.title 字段保留，列表不再展示） -->

                    <!-- 详情：超过高度显示「全文」，点开变「收起」（同瞬间内容区） -->
                    <div
                        v-if="item.event"
                        class="reg-item-event-wrap"
                        :class="{ 'is-clamped': !expanded[item.id] && overflow[item.id] }"
                    >
                        <p
                            :ref="'ev-' + item.id"
                            class="reg-item-event"
                            :class="{ 'is-clamped': !expanded[item.id] }"
                        >{{ item.event }}</p>
                        <button
                            v-if="overflow[item.id] || expanded[item.id]"
                            type="button"
                            class="reg-full-toggle"
                            @click="toggleFull(item)"
                        >{{ expanded[item.id] ? $t('notes.collapse') : $t('notes.showFull') }}</button>
                    </div>

                    <!--
                        附件缩略图：桌面一行 10 个、最后一个叠 +N；移动端全展示、超出屏宽横向滑动。
                        v1.4.1.12（需求）：整块挂 no-hswipe-guard —— 我的发布页靠左右滑动切换分类，
                        在附件上横滑时不能再触发切分类（附件之外的区域照常可以切）。
                    -->
                    <div v-if="visibleFiles(item).length" class="reg-item-files no-hswipe-guard">
                        <button
                            v-for="(f, fi) in visibleFiles(item)"
                            :key="f.fileId + '-' + fi"
                            type="button"
                            class="reg-item-file"
                            :title="f.originalName || f.name || ''"
                            @click.stop="openPreview(item, fi)"
                        >
                            <img
                                v-if="posterOf(f)"
                                :src="posterOf(f)"
                                class="reg-item-file-img"
                                :class="{ 'is-contain': f.mediaKind === 'video' }"
                                alt=""
                                loading="lazy"
                            />
                            <span v-else class="reg-item-file-cover">
                                <font-awesome-icon :icon="fileIcon(f.mediaKind)" />
                            </span>
                            <span v-if="f.mediaKind === 'video'" class="reg-item-file-play">
                                <font-awesome-icon icon="play" />
                            </span>
                            <span
                                v-if="hiddenCount(item) && fi === visibleFiles(item).length - 1"
                                class="reg-item-file-more"
                            >+{{ hiddenCount(item) }}</span>
                        </button>
                    </div>

                    <!--
                        标签行：复用瞬间的胶囊样式，点标签直接筛选；末尾「更多」菜单。
                        v1.4.1.11（需求）：发生对象 / 关联对象从这一行挪到它的上一行，
                        标签单独占一行，扫标签时不跟人名混在一起。
                        v1.4.1.13（需求）：标记挪到这一块的最前面 ——
                        顺序变成「标记 → 发生对象 → 标签」，标记始终在发生对象之前。
                    -->
                    <div class="reg-item-meta">
                        <!--
                            v1.4.1.14（需求）：标记和发生对象排在同一行，且标记在发生对象前面
                            （上一版把标记单独放了一行，这里改回同一行的首位）。
                        -->
                        <div v-if="item.markerName || item.subjectName || item.relatedName" class="reg-item-people">
                            <span v-if="item.markerName" class="reg-item-mark">
                                <font-awesome-icon icon="highlighter" />{{ item.markerName }}
                            </span>
                            <span v-if="item.subjectName">{{ $t('reg.fieldSubject') }}：{{ item.subjectName }}</span>
                            <span v-if="item.relatedName">{{ $t('reg.fieldRelated') }}：{{ item.relatedName }}</span>
                        </div>
                        <div class="reg-item-tagline">
                            <span v-if="item.tags && item.tags.length" class="reg-item-tags">
                                <button
                                    v-for="t in item.tags"
                                    :key="t"
                                    type="button"
                                    class="reg-tag"
                                    @click.stop="filterByTag(t)"
                                >#{{ t }}</button>
                            </span>
                            <el-dropdown
                                trigger="click"
                                placement="top-end"
                                class="reg-more"
                                @command="(cmd) => onCommand(cmd, item)"
                            >
                                <button type="button" class="reg-act reg-more-btn" :title="$t('notes.more')" @click.stop>
                                    <font-awesome-icon icon="ellipsis-h" />
                                </button>
                                <template #dropdown>
                                    <el-dropdown-menu>
                                        <template v-if="trashMode">
                                            <el-dropdown-item command="restore">
                                                <font-awesome-icon icon="undo" class="reg-menu-icon" />{{ $t('notes.restore') }}
                                            </el-dropdown-item>
                                            <el-dropdown-item command="purge" divided>
                                                <font-awesome-icon icon="trash" class="reg-menu-icon is-danger" />{{ $t('notes.purge') }}
                                            </el-dropdown-item>
                                        </template>
                                        <template v-else>
                                            <el-dropdown-item command="edit">
                                                <font-awesome-icon icon="pen-to-square" class="reg-menu-icon" />{{ $t('notes.edit') }}
                                            </el-dropdown-item>
                                            <el-dropdown-item command="delete" divided>
                                                <font-awesome-icon icon="trash" class="reg-menu-icon is-danger" />{{ $t('notes.delete') }}
                                            </el-dropdown-item>
                                        </template>
                                    </el-dropdown-menu>
                                </template>
                            </el-dropdown>
                        </div>
                    </div>
                </div>
            </article>
        </div>

        <div v-if="total > pageSize" class="reg-pager">
            <el-button size="small" :disabled="page <= 1" @click="reload(page - 1)">{{ $t('reg.prev') }}</el-button>
            <span class="reg-pager-info">{{ page }} / {{ Math.ceil(total / pageSize) }}（{{ total }}）</span>
            <el-button size="small" :disabled="page >= Math.ceil(total / pageSize)" @click="reload(page + 1)">{{ $t('reg.next') }}</el-button>
        </div>

        <!-- 系统灯箱：与瞬间内容区同一个组件（右上角详情、移动端下滑进详情） -->
        <MediaPreviewOverlay
            v-if="previewItems.length"
            v-model="previewVisible"
            :items="previewItems"
            :start-index="previewIndex"
            :show-detail="true"
            :record-detail="true"
            :detail-open="detailVisible"
            @detail="openFileDetail"
            @record-detail="openFileDetail"
            @close-detail="detailVisible = false"
        />

        <FileDetailDialog
            v-model="detailVisible"
            :file="detailFile"
            :file-link="detailFileLink"
            :urls="detailUrls"
            @download="onDetailDownload"
            @delete="onDetailDelete"
            @metadata-updated="onDetailMetadata"
        />

        <!-- v1.4.1.3：登记提交表单改成独立页面（/reg/new、/reg/edit/:id），这里不再挂弹窗 -->

        <!--
            v1.4.1.4（需求）：数值明细 —— 点卡片上的数值弹出。
            列出「默认数值 × 默认份量」与全部子清单组，最后给合计，
            与后端 total（金额口径）完全一致，账目一眼能对上。
        -->
        <el-dialog v-model="breakdownVisible" :title="$t('reg.subDetailTitle')" width="480px" append-to-body>
            <div v-if="breakdownItem" class="reg-bd">
                <p class="reg-bd-hint">{{ $t('reg.subDetailHint') }}</p>
                <div class="reg-bd-row reg-bd-row--head">
                    <span>{{ $t('reg.subDetailDefault') }}</span>
                    <span>{{ $t('reg.fieldAmount') }}</span>
                    <span>{{ $t('reg.fieldQuantity') }}</span>
                    <span>{{ $t('reg.subGroupAmount') }}</span>
                </div>
                <div class="reg-bd-row">
                    <span class="reg-bd-name">{{ breakdownItem.trackerName || $t('reg.subDetailDefault') }}</span>
                    <span>{{ fmtNum(breakdownItem.amount) }}</span>
                    <span>{{ fmtNum(breakdownItem.quantity || 1) }}</span>
                    <span>{{ fmtNum(defaultValueOf(breakdownItem)) }}</span>
                </div>

                <p class="reg-bd-sub">{{ $t('reg.subDetailSubs') }}</p>
                <div v-if="!breakdownItem.subGroups || !breakdownItem.subGroups.length" class="reg-bd-empty">
                    {{ $t('reg.subDetailEmpty') }}
                </div>
                <template v-else>
                    <div class="reg-bd-row reg-bd-row--head">
                        <span>{{ $t('reg.subGroupName') }}</span>
                        <span>{{ $t('reg.fieldAmount') }}</span>
                        <span>{{ $t('reg.fieldQuantity') }}</span>
                        <span>{{ $t('reg.subGroupAmount') }}</span>
                    </div>
                    <div v-for="(g, gi) in breakdownItem.subGroups" :key="`bd-${gi}`" class="reg-bd-row">
                        <span class="reg-bd-name">{{ g.name || '—' }}</span>
                        <span>{{ fmtNum(g.amount) }}</span>
                        <span>{{ fmtNum(g.quantity) }}</span>
                        <span>{{ fmtNum(subLineOf(g)) }}</span>
                    </div>
                </template>

                <div class="reg-bd-total">
                    <span>{{ $t('reg.subDetailTotal') }}</span>
                    <strong>{{ fmtAmount(breakdownItem) }}</strong>
                </div>
            </div>
            <template #footer>
                <el-button size="small" type="primary" @click="breakdownVisible = false">{{ $t('common.close') }}</el-button>
            </template>
        </el-dialog>

        <!--
            v1.4.1.14（需求）：时长明细 —— 点卡片上的时长结果弹出。
            显示截止时间与起始时间（没有起始时间就显示发生时间），
            再把时长本身按条目的时长单位给一遍，账能对得上。
        -->
        <el-dialog v-model="durationVisible" :title="$t('reg.durationDetailTitle')" width="420px" append-to-body>
            <div v-if="durationItem" class="reg-bd reg-dur">
                <div class="reg-dur-row">
                    <span class="reg-dur-label">
                        {{ durationItem.startAt ? $t('reg.fieldStartAt') : $t('reg.fieldTime') }}
                    </span>
                    <strong>{{ fmtTime(durationItem.startAt || durationItem.occurredAt) }}</strong>
                </div>
                <div class="reg-dur-row">
                    <span class="reg-dur-label">{{ $t('reg.fieldDueAt') }}</span>
                    <strong v-if="durationItem.dueAt">{{ fmtTime(durationItem.dueAt) }}</strong>
                    <span v-else class="reg-dur-none">{{ $t('reg.durationNoDue') }}</span>
                </div>
                <div class="reg-dur-row reg-dur-total">
                    <span class="reg-dur-label">{{ $t('reg.durationValue') }}</span>
                    <strong>{{ durationText(durationItem) }}</strong>
                </div>
                <p class="reg-bd-hint">{{ $t('reg.durationDetailHint') }}</p>
            </div>
            <template #footer>
                <el-button size="small" type="primary" @click="durationVisible = false">{{ $t('common.close') }}</el-button>
            </template>
        </el-dialog>

        <!--
            v1.4.1.9（需求）：条件判断结果明细 —— 点卡片上的结果值弹出。
            列出这个条目的全部判断条件（与登记表单 / 条目管理里定义的一致），
            并把「实际命中的第一组」标出来，方便核对为什么得到这个结论。
        -->
        <el-dialog v-model="verdictVisible" :title="$t('reg.condDetailTitle')" width="480px" append-to-body>
            <div v-if="verdictItem" class="reg-bd reg-vd">
                <p class="reg-bd-hint">{{ $t('reg.condDetailHint') }}</p>
                <div class="reg-vd-sum">
                    <span>{{ $t('reg.condTotal', { v: fmtNum(verdictItem.total) }) }}</span>
                    <strong>{{ verdictItem.verdict }}</strong>
                </div>
                <div class="reg-bd-row reg-bd-row--head reg-vd-row">
                    <span>#</span>
                    <span>{{ $t('reg.condOp') }}</span>
                    <span>{{ $t('reg.condValue') }}</span>
                    <span>{{ $t('reg.condResult') }}</span>
                </div>
                <div
                    v-for="(c, ci) in (verdictItem.conditions || [])"
                    :key="`vd-${ci}`"
                    class="reg-bd-row reg-vd-row"
                    :class="{ 'is-hit': ci === verdictHitIndex(verdictItem) }"
                >
                    <span>{{ ci + 1 }}</span>
                    <span>{{ condOpLabel(c.op) }}</span>
                    <span>{{ fmtNum(c.value) }}</span>
                    <span class="reg-vd-result">
                        {{ condResultText(c) }}
                        <em v-if="ci === verdictHitIndex(verdictItem)">{{ $t('reg.condDetailMatched') }}</em>
                    </span>
                </div>
                <p v-if="!(verdictItem.conditions || []).length" class="reg-bd-empty">{{ $t('reg.condEmpty') }}</p>
                <p class="reg-vd-foot">{{ $t('reg.condDetailRule') }}</p>
            </div>
            <template #footer>
                <el-button size="small" type="primary" @click="verdictVisible = false">{{ $t('common.close') }}</el-button>
            </template>
        </el-dialog>
    </section>
</template>

<script>
import fetchWithAuth from '@/utils/fetchWithAuth';
import MediaPreviewOverlay from '@/components/dashboard/MediaPreviewOverlay.vue';
import FileDetailDialog from '@/components/dashboard/FileDetailDialog.vue';
import { extOf, formatSize } from '@/utils/notes';
import { buildFileDetail } from '@/utils/fileDetail';
import { videoPoster } from '@/utils/videoPoster';

/**
 * v1.4.1.3：子清单组合计（数值 × 份量）。
 * 与后端 subTotalOf 同一套规则 —— 卡片上的数值必须和登记管理页的统计对得上。
 */
const subTotalOf = (item) => ((item && item.subGroups) || []).reduce((sum, g) => {
    const q = Number(g && g.quantity);
    const qty = !Number.isFinite(q) || q === 0 ? 1 : q;
    const a = Number(g && g.amount);
    return sum + (Number.isFinite(a) ? a : 0) * qty;
}, 0);

export default {
    name: 'RegPanel',
    components: { MediaPreviewOverlay, FileDetailDialog },
    props: {
        instanceId: { type: String, default: '' },
        /* v1.3.6：回收站模式（只列已删除，操作改为恢复 / 彻底删除） */
        trashMode: { type: Boolean, default: false },
    },
    emits: ['changed'],
    data() {
        return {
            list: [],
            trackers: [],
            tagOptions: [],
            total: 0,
            page: 1,
            pageSize: 20,
            loading: false,
            filterTracker: '',
            filterTag: '',
            range: 'all',
            keyword: '',
            exporting: false,
            /* 一行最多几个附件：桌面 10 / 移动 6（尺寸不变，超出叠 +N） */
            narrow: false,
            /* 视频首帧：fileId → dataURL */
            posters: {},
            /* 详情「全文 / 收起」：按条目 id 记 */
            expanded: {},
            overflow: {},
            /* 灯箱 */
            previewVisible: false,
            previewItems: [],
            previewIndex: 0,
            /* 文件详情 */
            detailVisible: false,
            detailFile: null,
            detailFileLink: '',
            detailUrls: null,
            /* v1.4.1.4：数值明细弹窗 */
            breakdownVisible: false,
            breakdownItem: null,
            /* v1.4.1.9：条件判断结果明细弹窗 */
            verdictVisible: false,
            verdictItem: null,
            /* v1.4.1.14：时长明细弹窗 */
            durationVisible: false,
            durationItem: null,
        };
    },
    computed: {
        maxFiles() {
            return this.narrow ? 6 : 10;
        },
    },
    watch: {
        instanceId() { this.reload(1); this.loadTrackers(); this.loadTags(); },
        trashMode() { this.reload(1); },
        filterTracker() { this.reload(1); },
        filterTag() { this.reload(1); },
        range() { this.reload(1); },
    },
    mounted() {
        this.syncNarrow();
        window.addEventListener('resize', this.syncNarrow);
        this.reload(1);
        this.loadTrackers();
        this.loadTags();
    },
    beforeUnmount() {
        window.removeEventListener('resize', this.syncNarrow);
    },
    methods: {
        syncNarrow() {
            this.narrow = typeof window !== 'undefined' && window.innerWidth <= 768;
        },
        fileIcon(kind) {
            if (kind === 'video') return 'film';
            if (kind === 'audio') return 'music';
            return 'file';
        },
        /** 图片直接用后端缩略图；视频用浏览器抽的首帧 */
        posterOf(f) {
            if (!f) return '';
            if (f.mediaKind === 'image') return f.thumbUrl || f.url || '';
            if (f.mediaKind === 'video') return this.posters[f.fileId] || '';
            return '';
        },
        /** 列表里的视频抽首帧（按 fileId 缓存，抽不到就显示胶片图标） */
        loadPosters() {
            const seen = new Set();
            for (const item of this.list) {
                for (const f of item.attachmentViews || []) {
                    if (f.mediaKind !== 'video' || this.posters[f.fileId] || seen.has(f.fileId)) continue;
                    seen.add(f.fileId);
                    videoPoster(f.url).then((dataUrl) => {
                        if (dataUrl) this.posters = { ...this.posters, [f.fileId]: dataUrl };
                    }).catch(() => {});
                }
            }
        },
        /**
         * 一行放多少个附件。
         * v1.4.1.10（需求）：移动端不再截断 —— 全部渲染，超出屏宽由容器横向滑动查看，
         * 所以这里的数量只对桌面端（10 个 + 最后一格叠 +N）有效。
         */
        visibleFiles(item) {
            const files = (item && item.attachmentViews) || [];
            if (this.narrow) return files;
            return files.slice(0, this.maxFiles);
        },
        hiddenCount(item) {
            /* 移动端全展示，不再有「+N」 */
            if (this.narrow) return 0;
            const n = ((item && item.attachmentViews) || []).length;
            return n > this.maxFiles ? n - this.maxFiles : 0;
        },
        rangeQuery() {
            const now = new Date();
            if (this.range === 'month') {
                return { from: new Date(now.getFullYear(), now.getMonth(), 1).getTime() };
            }
            if (this.range === 'year') {
                return { from: new Date(now.getFullYear(), 0, 1).getTime() };
            }
            return {};
        },
        async loadTags() {
            try {
                const qs = new URLSearchParams({ instanceId: this.instanceId || '' });
                const res = await fetchWithAuth(`/api/reg/tag-candidates?${qs.toString()}`);
                const data = await res.json().catch(() => []);
                this.tagOptions = Array.isArray(data) ? data : [];
            } catch (e) {
                this.tagOptions = [];
            }
        },
        async loadTrackers() {
            try {
                const qs = new URLSearchParams({ instanceId: this.instanceId || '' });
                const res = await fetchWithAuth(`/api/reg/trackers?${qs.toString()}`);
                const data = await res.json().catch(() => []);
                this.trackers = Array.isArray(data) ? data : [];
            } catch (e) {
                this.trackers = [];
            }
        },
        async reload(page) {
            this.loading = true;
            this.page = Math.max(1, Number(page) || 1);
            try {
                const qs = new URLSearchParams({
                    instanceId: this.instanceId || '',
                    page: String(this.page),
                    pageSize: String(this.pageSize),
                });
                if (this.trashMode) qs.set('trash', '1');
                if (this.filterTracker) qs.set('trackerName', this.filterTracker);
                if (this.filterTag) qs.set('tag', this.filterTag);
                if (this.keyword.trim()) qs.set('keyword', this.keyword.trim());
                const rq = this.rangeQuery();
                if (rq.from) qs.set('from', String(rq.from));
                const res = await fetchWithAuth(`/api/reg/entries?${qs.toString()}`);
                const data = await res.json().catch(() => ({}));
                this.list = Array.isArray(data.list) ? data.list : [];
                this.total = Number(data.total) || 0;
                this.$nextTick(() => {
                    this.measureEvents();
                    this.loadPosters();
                });
            } catch (e) {
                this.list = [];
                this.total = 0;
            } finally {
                this.loading = false;
            }
        },
        /**
         * 「全文」判定：折叠态下量 scrollHeight 与 max-height。
         * 量不到布局（还没渲染）时不动结论，避免刷新瞬间把所有卡片都标成溢出。
         */
        measureEvents() {
            const rows = this.list || [];
            const next = { ...this.overflow };
            for (const item of rows) {
                if (this.expanded[item.id]) continue;
                const el = this.$refs['ev-' + item.id];
                const node = Array.isArray(el) ? el[0] : el;
                if (!node || !node.clientHeight) continue;
                next[item.id] = node.scrollHeight > node.clientHeight + 2;
            }
            this.overflow = next;
        },
        toggleFull(item) {
            this.expanded = { ...this.expanded, [item.id]: !this.expanded[item.id] };
            this.$nextTick(this.measureEvents);
        },
        /**
         * v1.4.1.3（需求）：编辑改成进独立页面（不再是弹窗）。
         * back 带上当前列表地址，保存 / 取消后回到原来的筛选与页码。
         */
        openEdit(item) {
            const id = String((item && item.id) || '');
            if (!id) return;
            this.$router.push({
                path: `/reg/edit/${encodeURIComponent(id)}`,
                query: { instanceId: this.instanceId || '', back: this.$route.fullPath },
            }).catch(() => {});
        },
        onCommand(cmd, item) {
            if (cmd === 'edit') this.openEdit(item);
            else if (cmd === 'delete') this.remove(item);
            else if (cmd === 'restore') this.restore(item);
            else if (cmd === 'purge') this.purge(item);
        },
        /** v1.3.6：删除 = 移入回收站（软删除） */
        async remove(item) {
            try {
                await this.$confirm(this.$t('reg.trashConfirm'), this.$t('common.delete'), {
                    type: 'warning',
                    confirmButtonText: this.$t('common.confirm'),
                    cancelButtonText: this.$t('common.cancel'),
                });
            } catch (e) {
                return;
            }
            try {
                const res = await fetchWithAuth(`/api/reg/entries/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
                const data = await res.json().catch(() => ({}));
                if (!res.ok || data.success === false) throw new Error(data.message || this.$t('common.failed'));
                this.$message.success(this.$t('reg.trashOk'));
                this.reload(this.page);
                this.loadTrackers();
                this.$emit('changed');
            } catch (e) {
                this.$message.error(e.message || this.$t('common.failed'));
            }
        },
        /** v1.3.6：从回收站恢复 */
        async restore(item) {
            try {
                const res = await fetchWithAuth(`/api/reg/entries/${encodeURIComponent(item.id)}/restore`, { method: 'POST' });
                const data = await res.json().catch(() => ({}));
                if (!res.ok || data.success === false) throw new Error(data.message || this.$t('common.failed'));
                this.$message.success(this.$t('reg.restoreOk'));
                this.reload(this.page);
                this.$emit('changed');
            } catch (e) {
                this.$message.error(e.message || this.$t('common.failed'));
            }
        },
        /** v1.3.6：彻底删除（不可恢复） */
        async purge(item) {
            try {
                await this.$confirm(this.$t('reg.purgeConfirm'), this.$t('notes.purge'), {
                    type: 'warning',
                    confirmButtonText: this.$t('common.confirm'),
                    cancelButtonText: this.$t('common.cancel'),
                });
            } catch (e) {
                return;
            }
            try {
                const res = await fetchWithAuth(`/api/reg/entries/${encodeURIComponent(item.id)}/purge`, { method: 'DELETE' });
                const data = await res.json().catch(() => ({}));
                if (!res.ok || data.success === false) throw new Error(data.message || this.$t('common.failed'));
                this.$message.success(this.$t('reg.purgeOk'));
                this.reload(this.page);
            } catch (e) {
                this.$message.error(e.message || this.$t('common.failed'));
            }
        },
        /** v1.3.6：导出当前实例的登记数据（17 列 CSV） */
        async exportCsv() {
            this.exporting = true;
            try {
                const qs = new URLSearchParams({ instanceId: this.instanceId || '' });
                const res = await fetchWithAuth(`/api/reg/export?${qs.toString()}`);
                if (!res.ok) throw new Error(this.$t('common.failed'));
                const text = await res.text();
                const body = text.includes('\n') && text.indexOf('\n') > 2 ? text : `${text}\r\n`;
                const blob = new Blob([body], { type: 'text/csv;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const d = new Date();
                const pad = (n) => String(n).padStart(2, '0');
                const a = document.createElement('a');
                a.href = url;
                a.download = `登记数据-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.csv`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                setTimeout(() => URL.revokeObjectURL(url), 2000);
            } catch (e) {
                this.$message.error(e.message || this.$t('common.failed'));
            } finally {
                this.exporting = false;
            }
        },
        /** 条目名 → /reg?tracker=名称（新标签页） */
        regUrl(item) {
            const name = String((item && item.trackerName) || '');
            try {
                return this.$router.resolve({ path: '/reg', query: { tracker: name } }).href;
            } catch (e) {
                return `/reg?tracker=${encodeURIComponent(name)}`;
            }
        },
        /** 点标签 = 按标签筛选 */
        filterByTag(tag) {
            this.filterTag = String(tag || '');
            this.reload(1);
        },
        /* ── 灯箱 / 文件详情（与瞬间内容区同口径） ── */
        openPreview(item, index) {
            const files = (item.attachmentViews || []).filter(Boolean);
            if (!files.length) return;
            this.previewItems = files.map((a) => ({
                key: a.name || a.fileId,
                name: a.originalName || a.name,
                url: a.url,
                kind: a.mediaKind === 'file' ? 'other' : a.mediaKind,
                ext: extOf(a.originalName || a.name),
                sizeText: formatSize(a.size),
                user: '',
                recordId: a.fileId || '',
            }));
            this.previewIndex = Math.min(index, this.previewItems.length - 1);
            this.previewVisible = true;
        },
        applyDetailFile(file) {
            const built = buildFileDetail(file);
            this.detailFile = built.file;
            this.detailFileLink = built.fileLink;
            this.detailUrls = built.urls;
        },
        async openFileDetail(payload) {
            const key = (payload && (payload.key || payload.name)) || '';
            if (!key) return;
            this.applyDetailFile({ name: key, metadata: {} });
            this.detailVisible = true;
            try {
                const res = await fetchWithAuth(`/api/manage/metadata/${encodeURIComponent(key)}`);
                const json = await res.json().catch(() => ({}));
                const data = (json && json.data) || {};
                if (data.metadata) this.applyDetailFile({ name: data.name || key, metadata: data.metadata });
            } catch (e) {
                /* 拿不到元数据也把弹窗开着 */
            }
        },
        onDetailMetadata(payload) {
            const key = this.detailFile && this.detailFile.name;
            if (!key || !payload) return;
            this.applyDetailFile({ name: key, metadata: payload.metadata || payload });
        },
        onDetailDownload() {
            const url = this.detailUrls && this.detailUrls.originUrl;
            if (!url) return;
            const a = document.createElement('a');
            a.href = url;
            a.target = '_blank';
            a.rel = 'noopener';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
        },
        async onDetailDelete() {
            const key = this.detailFile && this.detailFile.name;
            if (!key) return;
            try {
                await this.$confirm(this.$t('dashboard.deleteConfirm'), this.$t('notes.deleteTitle'), {
                    confirmButtonText: this.$t('common.confirm'),
                    cancelButtonText: this.$t('common.cancel'),
                    type: 'warning',
                });
            } catch (e) {
                return;
            }
            try {
                const res = await fetchWithAuth(
                    `/api/manage/delete/${encodeURIComponent(key)}?instanceId=${encodeURIComponent(this.instanceId || '')}`,
                    { method: 'GET' },
                );
                if (!res.ok) throw new Error(this.$t('common.failed'));
                this.$message.success(this.$t('dashboard.deleteSuccess'));
                this.detailVisible = false;
                this.reload(this.page);
            } catch (e) {
                this.$message.error(e.message || this.$t('common.failed'));
            }
        },
        fmtTime(ms) {
            const d = new Date(Number(ms) || 0);
            if (!Number.isFinite(d.getTime())) return '';
            const pad = (n) => String(n).padStart(2, '0');
            return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
        },
        /** 数值前的正负号由「性质」决定；无性质就不加号，颜色也另算 */
        fmtAmount(item) {
            /*
             * v1.4.1.3（需求）：类型 = 时长时，数值改按「截止 - 起始」换算
             * （没有起始减发生时间，再没有减登记时间），与登记管理页的计算口径一致。
             * v1.4.1.12（需求）：换算单位改由条目的「时长单位」决定（时/分/秒/天/月/年），
             * 时长单位下的数值与展示名都由后端给出，两边同一份实现。
             */
            const isDuration = this.isDurationItem(item);
            const dir = Number(item.direction) || 0;
            const sign = dir === 1 ? '+' : (dir === -1 ? '-' : '');
            if (isDuration) return this.durationText(item);
            const n = Number(item.amount) * (Number(item.quantity) || 1) + subTotalOf(item);
            const v = Number.isFinite(n) ? n : 0;
            const abs = Math.abs(v);
            const unit = item.unit ? ` ${item.unit}${item.portion ? `/${item.portion}` : ''}` : '';
            /* v1.4.1.14：列表摘要最多 2 位小数 */
            return `${sign}${sign ? this.fmt2(abs) : this.fmt2(v)}${unit}`;
        },
        /** v1.4.1.12：这条登记是不是「时长」类型（时长类型不再显示主数值） */
        isDurationItem(item) {
            return String((item && item.tracker && item.tracker.valueType) || '') === 'duration';
        },
        /** v1.4.1.12：时长文本，如「90 分钟」（v1.4.1.14：最多 2 位小数） */
        durationText(item) {
            const v = Number(item && item.durationValue);
            const unit = String((item && item.durationUnitLabel) || '');
            const abs = Number.isFinite(v) ? v : 0;
            const dir = Number(item && item.direction) || 0;
            const sign = dir === 1 ? '+' : (dir === -1 ? '-' : '');
            return `${sign}${sign ? this.fmt2(Math.abs(abs)) : this.fmt2(abs)} ${unit}`.trim();
        },
        /** v1.4.1.12：非时长类型且有截止时间 → 数值后面补「| 时长」 */
        showDuration(item) {
            if (!item) return false;
            if (this.isDurationItem(item)) return true;
            return !!item.hasDue;
        },
        /** v1.4.1.12：登记类型短名（流水 / 存量 / 计数 / 时长 / 比值 / 单价） */
        typeShort(item) {
            const v = String((item && item.tracker && item.tracker.valueType) || '');
            const map = {
                flow: 'reg.typeShortFlow',
                stock: 'reg.typeShortStock',
                count: 'reg.typeShortCount',
                duration: 'reg.typeShortDuration',
                ratio: 'reg.typeShortRatio',
                price: 'reg.typeShortPrice',
            };
            return this.$t(map[v] || 'reg.typeShortFlow');
        },
        /* ── v1.4.1.4：数值明细 ───────────────────────────────── */
        openBreakdown(item) {
            this.breakdownItem = item || null;
            this.breakdownVisible = !!item;
        },
        /* ── v1.4.1.9：条件判断结果明细 ─────────────────────────── */
        openVerdict(item) {
            this.verdictItem = item || null;
            this.verdictVisible = !!item;
        },
        /* ── v1.4.1.14：时长明细 ─────────────────────────────── */
        openDuration(item) {
            this.durationItem = item || null;
            this.durationVisible = !!item;
        },
        /** 单条条件是否命中（与后端 verdictOf 同一套六种运算符） */
        condMatches(c, total) {
            const v = Number(c && c.value) || 0;
            const op = String((c && c.op) || '');
            if (op === '>') return total > v;
            if (op === '>=') return total >= v;
            if (op === '=') return total === v;
            if (op === '<=') return total <= v;
            if (op === '<') return total < v;
            if (op === '!=') return total !== v;
            return false;
        },
        /**
         * 实际命中的条件序号（-1 = 没命中）。
         * v1.4.1.9：多条命中以**第一组**为准，与后端 verdictOf 完全一致。
         */
        verdictHitIndex(item) {
            if (!item) return -1;
            const total = Number(item.total) || 0;
            const list = Array.isArray(item.conditions) ? item.conditions : [];
            for (let i = 0; i < list.length; i += 1) {
                if (!String(list[i].result || '').trim()) continue;
                if (this.condMatches(list[i], total)) return i;
            }
            return -1;
        },
        condOpLabel(op) {
            if (op === '=') return this.$t('reg.opEq');
            if (op === '!=') return this.$t('reg.opNe');
            return String(op || '');
        },
        /**
         * v1.4.1.12（需求）：条件结果 = 结果名 + 结果值 + 单位（与后端 condResultText 一致）。
         * 结果名为空 → 空串（该条件在提交时就被过滤掉）；结果值 / 单位为空则不拼。
         */
        condResultText(c) {
            const name = String((c && c.result) || '').trim();
            if (!name) return '';
            const raw = c.resultValue;
            const hasVal = !(raw === undefined || raw === null || String(raw).trim() === '');
            const val = hasVal ? String(Math.round((Number(raw) || 0) * 10000) / 10000) : '';
            const unit = String((c && c.resultUnit) || '').trim();
            return `${name}${val}${unit}`;
        },
        /** 数字展示：去掉浮点尾巴，最多 4 位小数（明细弹窗用） */
        fmtNum(v) {
            const n = Number(v);
            if (!Number.isFinite(n)) return '—';
            return String(Math.round(n * 10000) / 10000);
        },
        /**
         * v1.4.1.14（需求）：列表上的数值 / 时长最多显示 2 位小数。
         * 只用于卡片摘要（明细弹窗仍保留 4 位，核对账目时不被截断）。
         */
        fmt2(v) {
            const n = Number(v);
            if (!Number.isFinite(n)) return '0';
            return String(Math.round(n * 100) / 100);
        },
        /** 默认数值 × 默认份量（份量为空 / 0 按 1） */
        defaultValueOf(item) {
            if (!item) return 0;
            const q = Number(item.quantity);
            const qty = !Number.isFinite(q) || q === 0 ? 1 : q;
            return Math.round(Number(item.amount || 0) * qty * 10000) / 10000;
        },
        /** 单条子清单组的小计 = 数值 × 份量 */
        subLineOf(g) {
            const q = Number(g && g.quantity);
            const qty = !Number.isFinite(q) || q === 0 ? 1 : q;
            const a = Number(g && g.amount);
            return Math.round((Number.isFinite(a) ? a : 0) * qty * 10000) / 10000;
        },
        amountClass(item) {
            const dir = Number(item.direction) || 0;
            if (dir === 1) return 'is-pos';
            if (dir === -1) return 'is-neg';
            return 'is-plain';
        },
        /** 「上次 4500 元 / 43 天前」里的金额（上一条 × 份量 + 当时的单位） */
        fmtPrev(item) {
            const p = item && item.prev;
            if (!p) return '';
            const v = Number(p.value) || 0;
            const unit = p.unit ? ` ${p.unit}${p.portion ? `/${p.portion}` : ''}` : '';
            return `${v}${unit}`;
        },
        prevDays(item) {
            const p = item && item.prev;
            if (!p) return 0;
            const d = Math.floor((Number(item.occurredAt) - Number(p.occurredAt)) / 86400000);
            return Math.max(0, d);
        },
    },
};
</script>

<style scoped>
.reg-panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 2px 2px 24px;
}

.reg-toolbar {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    padding: 8px 10px;
    border: 1px solid var(--note-card-border, var(--glass-border));
    border-radius: 10px;
    background: var(--glass-bg);
}

.reg-filter-marker {
    width: 170px;
}

.reg-filter-tag {
    width: 150px;
}

.reg-filter-range {
    width: 108px;
}

.reg-filter-kw {
    width: 180px;
}

.reg-kw-icon {
    font-size: 12px;
    opacity: 0.6;
}

.reg-add-icon {
    margin-right: 5px;
}

/* v1.3.6：回收站提示条（与发布中心回收站同一观感） */
.reg-trash-banner {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    border: 1px solid var(--el-color-danger-light-7, rgba(245, 108, 108, 0.35));
    border-radius: 10px;
    background: var(--el-color-danger-light-9, rgba(245, 108, 108, 0.08));
    color: var(--el-color-danger);
    font-size: 12.5px;
}

.reg-trash-icon {
    font-size: 13px;
}

.reg-opt-name {
    margin-right: 8px;
}

.reg-opt-count {
    float: right;
    font-size: 11px;
    color: var(--el-text-color-secondary);
}

.reg-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 120px;
}

.reg-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 60px 0;
    color: var(--el-text-color-secondary);
    font-size: 13px;
}

.reg-empty-icon {
    font-size: 32px;
    opacity: 0.35;
}

.reg-item {
    display: flex;
    gap: 10px;
    padding: 10px 12px;
    border: 1px solid var(--note-card-border, var(--glass-border));
    border-radius: 10px;
    background: var(--note-card-bg, var(--el-bg-color));
}

.reg-item-main {
    flex: 1 1 auto;
    min-width: 0;
}

.reg-item-head {
    display: flex;
    align-items: baseline;
    gap: 8px;
    flex-wrap: wrap;
    font-size: 12px;
    color: var(--el-text-color-secondary);
}

.reg-item-place svg {
    margin-right: 3px;
    opacity: 0.7;
}

/* v1.4.1.12：时间后面的登记类型短名（流水 / 存量 / …） */
.reg-item-type {
    padding: 0 6px;
    border-radius: 999px;
    background: var(--el-fill-color-light);
    color: var(--el-text-color-secondary);
    font-size: 11px;
    line-height: 16px;
}

/* v1.4.1.12：时长（数值后面「| 90 分钟」，时长类型则单独占这一格） */
.reg-item-duration {
    margin-left: auto;
    display: inline-flex;
    align-items: baseline;
    gap: 4px;
    padding: 0 2px;
    font-size: 12.5px;
    color: var(--el-text-color-regular);
    font-variant-numeric: tabular-nums;
}
.reg-item-amount + .reg-item-duration {
    margin-left: 0;
}
.reg-item-pipe {
    font-style: normal;
    color: var(--el-text-color-placeholder);
}

/*
 * v1.3.5.10：数值颜色 —— 有「+」红色、有「-」绿色，
 * 没有符号的用正文色（与红绿都不同色），避免三种情况混成两种颜色。
 */
.reg-item-amount {
    margin-left: auto;
    /* v1.4.1.4：数值改成按钮（点开数值明细），这里把按钮的默认样式清掉 */
    display: inline-flex;
    align-items: center;
    padding: 0 2px;
    border: 0;
    background: transparent;
    font-family: inherit;
    font-size: 14px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
}

.reg-item-amount:hover {
    text-decoration: underline dotted;
    text-underline-offset: 3px;
}

/* v1.4.1.14：时长结果可点击（样式与数值同口径：正文色、点一下出明细） */
.reg-item-duration-btn {
    display: inline-flex;
    align-items: baseline;
    padding: 0 2px;
    border: 0;
    background: transparent;
    color: inherit;
    font-family: inherit;
    font-size: inherit;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
}

.reg-item-duration-btn:hover {
    text-decoration: underline dotted;
    text-underline-offset: 3px;
}

/* v1.4.1.14：时长明细弹窗 */
.reg-dur {
    gap: 2px;
}

.reg-dur-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 2px;
    border-bottom: 1px solid var(--el-border-color-lighter);
    font-size: 13px;
}

.reg-dur-label {
    color: var(--el-text-color-secondary);
    font-size: 12px;
}

.reg-dur-row strong {
    font-variant-numeric: tabular-nums;
    color: var(--el-text-color-primary);
}

.reg-dur-none {
    color: var(--el-text-color-placeholder);
    font-size: 12px;
}

.reg-dur-total strong {
    color: var(--el-color-primary);
    font-size: 15px;
}

.reg-dur .reg-bd-hint {
    margin-top: 8px;
}

/* v1.4.1.4：登记标记（与瞬间的标记同色系） */
.reg-item-mark {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 0 7px;
    border-radius: 999px;
    background: var(--el-fill-color-light);
    color: var(--el-text-color-secondary);
    font-size: 11px;
    line-height: 17px;
}

.reg-item-mark svg {
    opacity: 0.7;
}

/* v1.4.1.4：数值明细弹窗 */
.reg-bd {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 12px;
    color: var(--el-text-color-regular);
    text-align: left;
}

.reg-bd-hint,
.reg-bd-sub {
    margin: 0;
    color: var(--el-text-color-placeholder);
    font-size: 11px;
}

.reg-bd-sub {
    margin-top: 8px;
    font-weight: 600;
    color: var(--el-text-color-secondary);
}

.reg-bd-row {
    display: grid;
    grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr) minmax(0, 0.8fr) minmax(0, 1fr);
    align-items: center;
    gap: 6px;
    padding: 5px 2px;
    border-bottom: 1px solid var(--el-border-color-lighter);
    font-variant-numeric: tabular-nums;
}

.reg-bd-row--head {
    color: var(--el-text-color-placeholder);
    font-size: 11px;
    background: var(--el-fill-color-lighter);
}

.reg-bd-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.reg-bd-empty {
    padding: 6px 2px;
    color: var(--el-text-color-placeholder);
}

.reg-bd-total {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin-top: 8px;
    padding-top: 8px;
    border-top: 1px solid var(--el-border-color);
    font-size: 13px;
    color: var(--el-text-color-primary);
}

.reg-bd-total strong {
    font-size: 16px;
    font-variant-numeric: tabular-nums;
}

.reg-item-amount.is-pos {
    color: var(--el-color-danger);
}

.reg-item-amount.is-neg {
    color: var(--el-color-success);
}

.reg-item-amount.is-plain {
    /* v1.3.6：既无 + 也无 - 的数值固定为 #646464，和红/绿都不撞色 */
    color: #646464;
}

/*
 * v1.4.1.3：条件判断的结果胶囊 —— 贴在数值右侧，与数值同一行。
 * 用主色浅底（不是红绿）：结果文字本身没有「涨跌」含义，跟着数值的红绿走会误导。
 * v1.4.1.9：改成可点击（点开看命中条件），所以补上按钮复位与 hover 反馈。
 */
.reg-item-verdict {
    padding: 1px 8px;
    border: none;
    border-radius: 999px;
    background: var(--el-color-primary-light-9);
    color: var(--el-color-primary);
    font-family: inherit;
    font-size: 11px;
    font-weight: 600;
    line-height: 17px;
    max-width: 40%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
    transition: background 0.15s, color 0.15s;
}

.reg-item-verdict:hover {
    background: var(--el-color-primary-light-8);
    color: var(--el-color-primary-dark-2);
}

/* v1.4.1.9：条件判断明细弹窗 */
.reg-vd-sum {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin: 4px 0 6px;
    padding: 8px 10px;
    border-radius: 8px;
    background: var(--el-color-primary-light-9);
    color: var(--el-text-color-regular);
}

.reg-vd-sum strong {
    color: var(--el-color-primary);
    font-size: 15px;
}

.reg-vd-row {
    grid-template-columns: 28px minmax(0, 0.7fr) minmax(0, 0.9fr) minmax(0, 1.6fr);
}

.reg-vd-row.is-hit {
    border-radius: 6px;
    background: var(--el-color-primary-light-9);
    color: var(--el-color-primary-dark-2);
    font-weight: 600;
}

.reg-vd-result em {
    margin-left: 6px;
    padding: 0 6px;
    border-radius: 999px;
    background: var(--el-color-primary);
    color: #fff;
    font-size: 10px;
    font-style: normal;
    line-height: 16px;
}

.reg-vd-foot {
    margin: 8px 0 0;
    color: var(--el-text-color-placeholder);
    font-size: 11px;
}

/*
 * v1.4.1.14（需求）：标记回到「发生对象」同一行的最前面。
 * v1.4.1.11 曾让标记独立成行，这里把那一行撤掉，标记胶囊直接进 .reg-item-people。
 */
.reg-item-people .reg-item-mark {
    margin-right: 2px;
}

/* v1.4.1.13（需求）：位置独占「时间」的下一行（所有终端一致） */
.reg-item-placeline {
    margin-top: 3px;
    font-size: 12px;
    line-height: 1.5;
    color: var(--el-text-color-secondary);
}
.reg-item-placeline .reg-item-place {
    display: inline-flex;
    align-items: center;
}

/* 条目行（时间行的下一行） */
.reg-item-sub {
    display: flex;
    align-items: baseline;
    gap: 6px;
    flex-wrap: wrap;
    margin-top: 3px;
    font-size: 12.5px;
    color: var(--el-text-color-secondary);
    line-height: 1.5;
}

.reg-item-marker {
    color: var(--el-color-primary);
    /* v1.3.6：条目名称不加粗；可点击跳转 /reg?tracker=名称 */
    font-weight: 400;
    text-decoration: none;
}

a.reg-item-marker:hover {
    text-decoration: underline;
}

.reg-item-prev {
    color: var(--el-text-color-secondary);
}

.reg-item-title {
    margin: 4px 0 0;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--el-text-color-primary);
}

.reg-item-event-wrap {
    position: relative;
    margin-top: 4px;
}

.reg-item-event {
    margin: 0;
    font-size: 13px;
    line-height: 1.6;
    color: var(--el-text-color-regular);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

/* 折叠：最多 6 行左右，超出由「全文」按钮展开 */
.reg-item-event.is-clamped {
    max-height: 124px;
    overflow: hidden;
}

/*
 * v1.3.6：「全文」贴在最后一行内容的末尾（右下角）。
 * 折叠态绝对定位并用渐变遮住背后的文字；展开后回到正文末尾、右对齐。
 */
.reg-full-toggle {
    margin-top: 2px;
    padding: 0 6px;
    border: none;
    border-radius: 6px;
    background: var(--el-fill-color, rgba(127, 127, 127, 0.12));
    color: var(--el-color-primary);
    font-size: 12px;
    font-family: inherit;
    line-height: 1.6;
    cursor: pointer;
}

.reg-item-event-wrap.is-clamped .reg-full-toggle {
    position: absolute;
    right: 0;
    bottom: 0;
    margin: 0;
    padding-left: 22px;
    border-radius: 0 0 6px 0;
    background:
        linear-gradient(90deg, transparent 0, var(--note-card-bg, var(--el-bg-color)) 22px);
}

.reg-item-event-wrap:not(.is-clamped) .reg-full-toggle {
    display: block;
    margin-left: auto;
}

.reg-full-toggle:hover {
    text-decoration: underline;
}

/* 附件缩略图：一行，尺寸固定 1:1，桌面超出部分在最后一格叠 +N */
.reg-item-files {
    display: flex;
    gap: 6px;
    margin-top: 8px;
    overflow: hidden;
}

/*
 * v1.4.1.10（需求）：移动端附件超过屏幕宽度时直接横向滑动。
 * 原来这里是 overflow:hidden 硬裁 —— 第 7 个起就看不到了，点也点不着。
 * 现在全部渲染、容器横向滚，滑动条隐藏（触屏本来也看不见）。
 */
@media (max-width: 768px) {
    .reg-item-files {
        overflow-x: auto;
        overflow-y: hidden;
        -webkit-overflow-scrolling: touch;
        overscroll-behavior-x: contain;
        scrollbar-width: none;
        padding-bottom: 2px;
    }

    .reg-item-files::-webkit-scrollbar {
        display: none;
    }
}

.reg-item-file {
    position: relative;
    flex: 0 0 auto;
    width: 54px;
    height: 54px;
    padding: 0;
    border: none;
    border-radius: 7px;
    overflow: hidden;
    background: var(--note-cell-bg, rgba(127, 127, 127, 0.12));
    cursor: pointer;
}

.reg-item-file-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
}

.reg-item-file-img.is-contain {
    object-fit: contain;
    background: #000;
}

.reg-item-file-cover {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    color: var(--el-text-color-secondary);
    font-size: 17px;
}

.reg-item-file-play {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    font-size: 13px;
    text-shadow: 0 1px 4px rgba(0, 0, 0, 0.5);
    pointer-events: none;
}

.reg-item-file-more {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(0, 0, 0, 0.45);
    color: #fff;
    font-size: 14px;
    font-weight: 600;
}

/*
 * v1.4.1.11（需求）：发生对象 / 关联对象移到标签的上一行 ——
 * 这里改成上下两行（人名行 + 标签行），标签行末尾仍贴「更多」按钮。
 */
.reg-item-meta {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: 6px;
    font-size: 11.5px;
    color: var(--el-text-color-secondary);
}

.reg-item-people {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
}

.reg-item-tagline {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    min-height: 28px;
}

.reg-item-tags {
    display: inline-flex;
    gap: 6px;
    flex-wrap: wrap;
}

/* v1.3.6：标签复用瞬间的胶囊样式，可点击筛选 */
.reg-tag {
    padding: 1px 7px;
    border: none;
    border-radius: 999px;
    background: var(--note-tag-bg, rgba(127, 127, 127, 0.12));
    color: var(--note-tag-color, var(--el-text-color-regular));
    font-size: 12px;
    font-family: inherit;
    cursor: pointer;
}

.reg-tag:hover {
    color: var(--el-color-primary);
}

/* 「更多」按钮贴在标签行末尾 */
.reg-more {
    margin-left: auto;
}

.reg-act {
    width: 28px;
    height: 28px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--glass-border);
    border-radius: 8px;
    background: transparent;
    color: var(--el-text-color-secondary);
    cursor: pointer;
}

.reg-act:hover {
    color: var(--el-color-primary);
    border-color: var(--el-color-primary-light-5);
}

.reg-more-btn {
    padding: 0;
    /* v1.4.1.14（需求）：「更多」按钮不要外框 */
    border: 0;
    background: transparent;
}

.reg-more-btn:hover {
    border: 0;
    color: var(--el-color-primary);
}

.reg-menu-icon {
    margin-right: 6px;
    font-size: 12px;
    opacity: 0.8;
}

.reg-menu-icon.is-danger {
    color: var(--el-color-danger);
}

.reg-pager {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
    padding: 8px 0;
}

.reg-pager-info {
    font-size: 12px;
    color: var(--el-text-color-secondary);
}

@media (max-width: 768px) {
    .reg-filter-marker,
    .reg-filter-tag,
    .reg-filter-kw {
        width: 100%;
    }

    .reg-filter-range {
        width: 120px;
    }

    .reg-add-btn {
        margin-left: 0;
    }

    .reg-item-file {
        width: 48px;
        height: 48px;
    }

    /*
     * v1.4.1.13（需求）：位置已经拆成独立的一行（.reg-item-placeline），
     * 全终端一致，这里不再需要 order / flex-basis 的移动端补丁。
     */
}
</style>
