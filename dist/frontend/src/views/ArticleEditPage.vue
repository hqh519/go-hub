<template>
    <!--
        文章编辑页（v1.4.0）—— /article/edit/:id
        ----------------------------------------------------------------------------
        整页承载文章的全部模块：标题 / 摘要 / 封面 / 分类 / 标签 / 备注 / 正文 / 页签。
        模块区与编辑器都在 ArticleEditPanel 里，与待办页右栏共用同一个组件 ——
        需求明确「待办页文章页有什么就得有什么」，两处各写一遍必然慢慢长歪。
    -->
    <div class="aep-page" :class="{ 'is-mobile': isMobile }">
        <div class="aep-topbar">
            <DashboardTabs active-tab="article">
                <!-- v1.4.2.1（需求）：页面切换下拉尾部加「切换实例」，与记事管理页完全一致 -->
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
            <div class="aep-topbar-right">
                <!--
                    v1.4.2.1（需求）：文章编辑页顶栏与列表页对齐 ——
                    「新建文章」后面紧跟「发布 / 取消发布」与「回收站」，
                    原来这两个动作在编辑区上方的「编辑文章」栏里，那条栏已整体删除。
                -->
                <button type="button" class="aep-publish-btn" @click="createArticle">
                    <font-awesome-icon icon="plus" class="aep-publish-icon" />
                    <span>{{ $t('article.newArticle') }}</span>
                </button>
                <button
                    v-if="editorStatus"
                    type="button"
                    class="aep-icon-btn"
                    :class="{ 'is-on': editorStatus === 'published' }"
                    :title="editorStatus === 'published' ? $t('article.unpublish') : $t('article.publish')"
                    @click="$refs.panel?.togglePublish?.()"
                >
                    <font-awesome-icon :icon="editorStatus === 'published' ? 'eye-slash' : 'upload'" />
                </button>
                <button
                    v-if="editorStatus"
                    type="button"
                    class="aep-icon-btn is-danger"
                    :title="$t('article.delete')"
                    @click="$refs.panel?.remove?.()"
                >
                    <font-awesome-icon icon="trash" />
                </button>
                <button type="button" class="aep-icon-btn" :title="$t('article.backToList')" @click="goList">
                    <font-awesome-icon icon="list" />
                </button>
            </div>
        </div>
        <div class="aep-body">
            <ArticleEditPanel
                ref="panel"
                :article-id="articleId"
                type="article"
                :instance-id="instanceId"
                :folders="folders"
                :toolbar-config="editorConfig.toolbarLines || []"
                :editor-config="editorConfig"
                @close="goList"
                @changed="onChanged"
                @state="onEditorState"
            />
        </div>
        <!-- v1.4.2.1：切换实例面板（与记事管理页 / 待办页同一个组件） -->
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
import DashboardTabs from '@/components/DashboardTabs.vue';
import ArticleEditPanel from '@/components/article/ArticleEditPanel.vue';
import InstanceSwitchDialog from '@/components/InstanceSwitchDialog.vue';
import { fetchFolders, setArticleInstance, createArticle as apiCreateArticle, articleError } from '@/utils/articleApi';
import { fetchEditorConfig } from '@/utils/articleEditorConfig';
import { ensureInstanceUnlocked, revokeInstanceUnlock } from '@/utils/instanceSwitch';
import { ElMessage } from 'element-plus';
import axios from '@/utils/axios';

export default {
    name: 'ArticleEditPage',
    components: { DashboardTabs, ArticleEditPanel, InstanceSwitchDialog },
    data() {
        return {
            isMobile: false,
            instance: '',
            instances: [],
            showInstanceDialog: false,
            folders: [],
            editorConfig: { toolbarLines: [] },
            /** v1.4.2.1：当前文章的发布状态（空 = 还没加载完） */
            editorStatus: '',
        };
    },
    computed: {
        instanceId() {
            return this.instance || '';
        },
        articleId() {
            return String(this.$route?.params?.id || '');
        },
        /** 当前实例在实例列表里的序号（1 起；0 = 未命中，退回服务器图标） */
        instanceSeq() {
            const cur = String(this.instanceId || '');
            if (!cur) return 0;
            const idx = this.instances.findIndex((i) => String(i.id) === cur);
            return idx >= 0 ? idx + 1 : 0;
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
        this.fetchInstances();
        this.editorConfig = await fetchEditorConfig(this.instance);
        await this.loadFolders();
    },
    beforeUnmount() {
        window.removeEventListener('resize', this.syncViewport);
    },
    methods: {
        syncViewport() {
            this.isMobile = window.innerWidth <= 900;
        },
        async loadFolders() {
            try {
                const r = await fetchFolders('article');
                this.folders = Array.isArray(r?.nodes) ? r.nodes : [];
            } catch (e) {
                this.folders = [];
            }
        },
        goList() {
            this.$router.push('/article');
        },
        onChanged() {
            // 标题改了要让返回后的列表立刻反映：列表页每次进入都会重拉，这里不用做额外同步
        },
        /** v1.4.2.1：编辑面板把发布状态顶上来，顶栏按钮据此换图标与 tooltip */
        onEditorState(payload) {
            if (payload && payload.status) this.editorStatus = String(payload.status);
        },
        /** v1.4.2.1：在编辑页也能直接新建 —— 与列表页顶栏同一个入口 */
        async createArticle() {
            try {
                const r = await apiCreateArticle({ type: 'article', folderId: '', title: '' });
                if (!r?.id) throw new Error(this.$t('article.saveFail'));
                this.$router.replace({ path: `/article/edit/${encodeURIComponent(r.id)}` }).catch(() => {});
            } catch (e) {
                ElMessage.error(articleError(e).message || this.$t('article.saveFail'));
            }
        },
        /* ── v1.4.2.1：切换实例（复刻记事管理页 / 待办页） ───────────────── */
        async fetchInstances() {
            try {
                const res = await axios.get('/api/instances');
                const list = Array.isArray(res.data) ? res.data : [];
                // 与记事页同一排序：按创建时间正序，序号才稳定
                this.instances = [...list].sort(
                    (a, b) => (new Date(a.createdAt).getTime() || 0) - (new Date(b.createdAt).getTime() || 0),
                );
            } catch (e) {
                this.instances = [];
            }
        },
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
            setArticleInstance(next);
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
.aep-page {
    display: flex;
    /* 全站后台有若干处 text-align: center 的继承，这里显式归左，避免列表文字居中 */
    text-align: left;
    flex-direction: column;
    height: 100vh;
    height: 100dvh;
    background: var(--el-bg-color-page);
    overflow: hidden;
}
.aep-topbar {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 14px;
    background: var(--el-bg-color);
    border-bottom: 1px solid var(--el-border-color-lighter);
}
/* ── v1.4.2.1（需求）：页面切换下拉里的「切换实例」条目，逐字复刻记事管理页 ── */
.aep-page :deep(.page-option-sep) {
    flex: 0 0 auto;
    height: 1px;
    margin: 6px 4px;
    background: var(--el-border-color-lighter);
    opacity: 0.9;
}
.aep-page :deep(.admin-page-instance-option) {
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
.aep-page :deep(.admin-page-instance-option:hover) {
    color: var(--el-color-primary);
}
.aep-page :deep(.admin-page-instance-seq) {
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
.aep-page :deep(.admin-page-instance-icon) {
    font-size: 13px;
    opacity: 0.75;
}
.aep-topbar-right {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 4px;
}
/* v1.4.2.1：与文章列表页顶栏的「新建文章」同一套外观 */
.aep-publish-btn {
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
.aep-publish-btn:hover {
    filter: brightness(1.06);
}
.aep-publish-icon {
    font-size: 12px;
}
.aep-icon-btn {
    width: 30px;
    height: 30px;
    border: none;
    border-radius: 7px;
    background: transparent;
    color: var(--el-text-color-regular);
    cursor: pointer;
    font-size: 13px;
}
.aep-icon-btn:hover {
    background: var(--el-fill-color);
    color: var(--el-color-primary);
}
/* v1.4.2.1：已发布高亮、删除走危险色（与列表页顶栏一致） */
.aep-icon-btn.is-on {
    color: var(--el-color-primary);
    background: var(--el-color-primary-light-9);
}
.aep-icon-btn.is-danger:hover {
    background: var(--el-color-danger-light-9);
    color: var(--el-color-danger);
}
.aep-body {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    background: var(--el-bg-color);
}
.aep-body > * {
    flex: 1 1 auto;
    min-width: 0;
}
</style>
