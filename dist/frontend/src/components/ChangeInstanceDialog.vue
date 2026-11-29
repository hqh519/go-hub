<template>
    <!--
        更改实例弹窗（v1.4.2）
        ----------------------------------------------------------------------------
        需求：瞬间 / 登记条目 / 记事节点 / 待办分类 / 文章分类的「更多菜单」里
        都要能把这条内容（连同其下内容）整体移到同账号的另一个实例。
        五处用的是同一个面板 —— 与图床管理页「移动文件」的第一步同一个口径：
        只列**接收方**实例（当前这个不列），点一条就交给调用方去搬。

        实例列表由组件自己拉：调用方只管打开、拿到 pick 事件后调自己的接口，
        避免每个页面各写一份「拉实例 + 排序」的重复代码。
    -->
    <el-dialog
        :model-value="modelValue"
        :title="title || $t('article.changeInstanceTitle')"
        width="420px"
        append-to-body
        align-center
        class="change-instance-dialog"
        @update:model-value="$emit('update:modelValue', $event)"
        @open="load"
    >
        <p v-if="tip" class="ci-tip">{{ tip }}</p>
        <div class="ci-list" v-loading="loading">
            <button
                v-if="currentId"
                type="button"
                class="ci-item"
                @click="pick('')"
            >
                <span class="ci-icon"><font-awesome-icon icon="server" /></span>
                <span class="ci-name">{{ $t('instancePicker.defaultInstance') }}</span>
                <font-awesome-icon icon="right-left" class="ci-go" />
            </button>
            <button
                v-for="ins in targets"
                :key="'ci-' + ins.id"
                type="button"
                class="ci-item"
                @click="pick(ins.id)"
            >
                <span class="ci-seq">{{ seqOf(ins) }}</span>
                <span class="ci-name">{{ ins.name }}</span>
                <span v-if="ins.note" class="ci-note">{{ ins.note }}</span>
                <font-awesome-icon icon="right-left" class="ci-go" />
            </button>
            <div v-if="!loading && !targets.length && !currentId" class="ci-empty">
                {{ $t('instancePicker.empty') }}
            </div>
        </div>
        <template #footer>
            <el-button size="small" @click="$emit('update:modelValue', false)">{{ $t('common.cancel') }}</el-button>
        </template>
    </el-dialog>
</template>

<script>
import axios from '@/utils/axios';

export default {
    name: 'ChangeInstanceDialog',
    props: {
        modelValue: { type: Boolean, default: false },
        /** 内容当前所在的实例 id（空 = 默认实例）；列表里会把它排除掉 */
        instanceId: { type: String, default: '' },
        /** 面板标题 / 说明（说明里一般带上内容名称） */
        title: { type: String, default: '' },
        tip: { type: String, default: '' },
    },
    emits: ['update:modelValue', 'pick'],
    data() {
        return { loading: false, instances: [] };
    },
    computed: {
        currentId() {
            return String(this.instanceId || '');
        },
        targets() {
            return this.instances.filter((i) => String(i.id) !== this.currentId);
        },
    },
    methods: {
        async load() {
            this.loading = true;
            try {
                const res = await axios.get('/api/instances');
                const list = Array.isArray(res.data) ? res.data : [];
                this.instances = [...list].sort(
                    (a, b) => (new Date(a.createdAt).getTime() || 0) - (new Date(b.createdAt).getTime() || 0),
                );
            } catch (e) {
                this.instances = [];
            } finally {
                this.loading = false;
            }
        },
        seqOf(ins) {
            const pos = this.instances.findIndex((i) => i && i.id === ins.id);
            return pos >= 0 ? pos + 1 : 0;
        },
        pick(id) {
            this.$emit('pick', id == null ? '' : String(id));
            this.$emit('update:modelValue', false);
        },
    },
};
</script>

<style scoped>
.ci-tip {
    margin: 0 0 10px;
    font-size: 12.5px;
    line-height: 1.6;
    color: var(--el-text-color-secondary);
}
.ci-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-height: 56vh;
    overflow-y: auto;
}
.ci-item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 12px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 10px;
    background: transparent;
    color: var(--el-text-color-regular);
    font-family: inherit;
    font-size: 13px;
    text-align: left;
    cursor: pointer;
}
.ci-item:hover {
    border-color: var(--el-color-primary);
    color: var(--el-color-primary);
}
.ci-icon {
    font-size: 12px;
    opacity: 0.8;
}
.ci-seq {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 18px;
    height: 18px;
    padding: 0 4px;
    border-radius: 999px;
    background: var(--el-color-primary);
    color: #fff;
    font-size: 11px;
    font-weight: 600;
}
.ci-name {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.ci-note {
    font-size: 11px;
    color: var(--el-text-color-secondary);
}
.ci-go {
    font-size: 11px;
    opacity: 0.55;
}
.ci-empty {
    padding: 24px 0;
    text-align: center;
    font-size: 12.5px;
    color: var(--el-text-color-secondary);
}
</style>
