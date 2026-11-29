<template>
    <!--
        v1.4.2（需求）：所有「日期时间」选择面板的底部，在「此刻」左侧加一组
        「输入数字 + 单位（时 / 天 / 月 / 年）」，点面板上的「确定」时按
        「当前时间 + N 个单位」算出时间并回填。

        为什么要包一层组件：面板是 Element Plus 自己渲染并 teleport 到 body 的，
        它没有 footer 插槽，只能在面板打开后把一行 DOM 插进 .el-picker-panel__footer。
        而「回填」必须写进 v-model —— 光改 DOM 改不动组件状态，所以必须由这一层持有
        模型值的读写权：v-model 继续透传，面板上的「确定」被我们在捕获阶段接管。
    -->
    <el-date-picker
        ref="inner"
        v-bind="$attrs"
        :model-value="modelValue"
        :popper-class="popperClass"
        @update:model-value="onInnerInput"
        @visible-change="onVisibleChange"
    />
</template>

<script>
let uidSeq = 0;

/** 按 dayjs 风格的常见占位符格式化（只支持本项目用到的几个，不引第三方库） */
function formatByPattern(date, pattern) {
    const d = date instanceof Date ? date : new Date(date);
    const p2 = (n) => String(n).padStart(2, '0');
    const map = {
        YYYY: String(d.getFullYear()),
        MM: p2(d.getMonth() + 1),
        DD: p2(d.getDate()),
        HH: p2(d.getHours()),
        mm: p2(d.getMinutes()),
        ss: p2(d.getSeconds())
    };
    if (String(pattern).trim() === 'x') return String(d.getTime());
    return String(pattern).replace(/YYYY|MM|DD|HH|mm|ss/g, (k) => map[k] ?? k);
}

/**
 * 在基准时间上加 N 个单位。
 * 月 / 年要处理「1 月 31 日 + 1 月」这类溢出：先把日置 1、加完月再夹回当月最大天数，
 * 否则 new Date(2026, 1, 31) 会自动滚到 3 月 3 日。
 */
function addOffset(base, n, unit) {
    const d = new Date(base.getTime());
    if (unit === 'hour') {
        d.setHours(d.getHours() + n);
        return d;
    }
    if (unit === 'day') {
        d.setDate(d.getDate() + n);
        return d;
    }
    const day = d.getDate();
    d.setDate(1);
    if (unit === 'month') d.setMonth(d.getMonth() + n);
    else d.setFullYear(d.getFullYear() + n);
    const maxDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, maxDay));
    return d;
}

export default {
    name: 'QuickDateTimePicker',
    inheritAttrs: false,
    props: {
        modelValue: { type: [Date, String, Number, Array], default: null }
    },
    emits: ['update:modelValue'],
    data() {
        uidSeq += 1;
        return {
            uid: `qdt-${uidSeq}`,
            /* 上层若自己传了 popper-class，合并保留（有的页面靠它做窄屏居中） */
            popperClass: `qdt-popper ${this.$attrs['popper-class'] || ''} ${`qdt-${uidSeq}`}`.trim(),
            rowEl: null,
            footerEl: null,
            offsetValue: '',
            offsetUnit: 'day',
            confirmBtn: null,
            onFooterClick: null
        };
    },
    beforeUnmount() {
        this.cleanup();
    },
    methods: {
        onInnerInput(v) {
            this.$emit('update:modelValue', v);
        },

        async onVisibleChange(open) {
            if (!open) {
                this.cleanup();
                return;
            }
            /* 面板刚开时 popper 可能还没挂上，重试几次（很短，用户无感） */
            for (let i = 0; i < 8; i += 1) {
                await new Promise((r) => setTimeout(r, 30));
                if (this.injectRow()) return;
            }
        },

        panelEl() {
            const list = [...document.querySelectorAll(`.${this.uid}`)];
            return list.find((el) => el.style.display !== 'none') || null;
        },

        injectRow() {
            const panel = this.panelEl();
            const footer = panel && panel.querySelector('.el-picker-panel__footer');
            if (!footer) return false;
            if (this.footerEl === footer && footer.querySelector(`.${this.uid}-row`)) return true;

            this.cleanup();

            const row = document.createElement('span');
            row.className = `qdt-row ${this.uid}-row`;
            row.innerHTML = [
                '<input class="qdt-input" type="number" min="1" step="1" inputmode="numeric" />',
                '<select class="qdt-unit">',
                `<option value="hour">时</option>`,
                `<option value="day" selected>天</option>`,
                `<option value="month">月</option>`,
                `<option value="year">年</option>`,
                '</select>',
                '<span class="qdt-tail">后</span>'
            ].join('');

            const input = row.querySelector('.qdt-input');
            const unit = row.querySelector('.qdt-unit');
            input.value = this.offsetValue;
            unit.value = this.offsetUnit;
            input.addEventListener('input', () => { this.offsetValue = input.value; });
            unit.addEventListener('change', () => { this.offsetUnit = unit.value; });
            /* 输入框里的回车 = 直接确认（键盘操作更顺，不用回到面板点确定） */
            input.addEventListener('keydown', (ev) => {
                if (ev.key === 'Enter') {
                    ev.preventDefault();
                    ev.stopPropagation();
                    this.applyOffset();
                }
            });

            footer.insertBefore(row, footer.firstChild);

            /* 确定按钮：Element 里带 is-plain 的那枚（「此刻」是 is-text） */
            this.confirmBtn = [...footer.querySelectorAll('button')].find((b) => b.classList.contains('is-plain')) || null;
            this.footerEl = footer;
            this.rowEl = row;

            /*
             * 捕获阶段挂在 footer 上：Vue 的 click 绑在按钮自身，
             * 只有从祖先的捕获阶段截住，才能在它之前把这次点击吃掉。
             */
            this.onFooterClick = (ev) => {
                const btn = ev.target && ev.target.closest ? ev.target.closest('button') : null;
                if (!btn || btn !== this.confirmBtn) return;
                if (!this.hasOffset()) return; // 没填数字 → 走原来的「确定」逻辑
                ev.preventDefault();
                ev.stopPropagation();
                this.applyOffset();
            };
            footer.addEventListener('click', this.onFooterClick, true);
            return true;
        },

        hasOffset() {
            const n = Number(this.offsetValue);
            return Number.isFinite(n) && n > 0;
        },

        /** 当前面板上的「输入值 + 单位」是否构成了有效偏移 */
        applyOffset() {
            const n = Number(this.offsetValue);
            if (!Number.isFinite(n) || n <= 0) return;
            const target = addOffset(new Date(), n, this.offsetUnit);
            const fmt = this.$attrs['value-format'];
            const value = fmt ? formatByPattern(target, fmt) : target;
            this.$emit('update:modelValue', value);
            this.offsetValue = '';
            if (this.rowEl) this.rowEl.querySelector('.qdt-input').value = '';
            const inner = this.$refs.inner;
            if (inner && typeof inner.handleClose === 'function') inner.handleClose();
            this.cleanup();
        },

        cleanup() {
            if (this.footerEl && this.onFooterClick) {
                this.footerEl.removeEventListener('click', this.onFooterClick, true);
            }
            if (this.rowEl && this.rowEl.parentNode) this.rowEl.parentNode.removeChild(this.rowEl);
            this.rowEl = null;
            this.footerEl = null;
            this.confirmBtn = null;
            this.onFooterClick = null;
        }
    }
};
</script>

<style>
/*
 * 面板被 teleport 到 body，scoped 样式够不到，这里用全局样式并统一加 qdt- 前缀。
 * 尺寸对齐 Element 的 small 尺寸按钮（高 24px / 字号 12px），不抢「确定」的注意力。
 */
.qdt-row {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin-right: auto;
    padding-left: 2px;
    font-size: 12px;
    color: var(--el-text-color-regular);
}
.qdt-row .qdt-input {
    width: 56px;
    height: 24px;
    padding: 0 6px;
    border: 1px solid var(--el-border-color);
    border-radius: 4px;
    background: var(--el-fill-color-blank);
    color: var(--el-text-color-regular);
    font-size: 12px;
    outline: none;
}
.qdt-row .qdt-input:focus {
    border-color: var(--el-color-primary);
}
/* 去掉数字框的上下箭头：宽度只有 56px，箭头会挤掉输入区 */
.qdt-row .qdt-input::-webkit-outer-spin-button,
.qdt-row .qdt-input::-webkit-inner-spin-button {
    appearance: none;
    margin: 0;
}
.qdt-row .qdt-input {
    appearance: textfield;
}
.qdt-row .qdt-unit {
    height: 24px;
    padding: 0 2px;
    border: 1px solid var(--el-border-color);
    border-radius: 4px;
    background: var(--el-fill-color-blank);
    color: var(--el-text-color-regular);
    font-size: 12px;
    outline: none;
}
.qdt-row .qdt-tail {
    color: var(--el-text-color-secondary);
}
</style>
