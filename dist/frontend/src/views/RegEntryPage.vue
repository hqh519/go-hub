<template>
    <!--
        v1.4.1.3 登记提交页（独立页面）
        ----------------------------------------------------------------------------
        需求：登记表单从弹窗改成独立页面（/reg/new、/reg/edit/:id）。
        字段顺序沿用原来的参考图：标题 / 详情 / 条目 / 描述 /
        类型·性质 / 数值·份量 / 单位·分母·币种 / 条件判断 / 三个时间 / 发生人·关联人 / 标签 / 位置 / 标记，
        这一版新增两块：
          · 子清单组（名称 / 性质 / 数值 / 份量，可无限添加，一起计入总数值）；
          · 条件判断（条件 / 判断值 / 结果，可无限添加，命中结果在「我的发布」显示；
            只有第一次创建条目时可设置，之后锁定，改到条目管理里改）。
        v1.4.1.7（需求）：标记挪到「条件判断」下一行、位置挪到「标签」下一行。
        v1.4.1.8（需求）：三个时间挪到「发生人·关联人」上一行、标记挪到「位置」下一行（表单最后一项）。
        页面骨架与文章编辑页一致：顶栏（页面切换 + 返回 + 保存）+ 可滚动正文。
    -->
    <div class="rep-page">
        <div class="rep-topbar">
            <DashboardTabs active-tab="reg" />
            <span class="rep-topbar-title">{{ isEdit ? $t('reg.editTitle') : $t('reg.addTitle') }}</span>
            <div class="rep-topbar-right">
                <el-button size="small" @click="goBack">{{ $t('common.cancel') }}</el-button>
                <el-button size="small" type="primary" :loading="saving" @click="requestSubmit">
                    {{ $t('common.save') }}
                </el-button>
            </div>
        </div>

        <div class="rep-body">
            <div v-loading="loading" class="rep-inner">
        <!--
            v1.3.5.7（需求：标题输入框要能被浏览器记忆）：
            用真正的 <form autocomplete="on"> 包一层，标题输入框带 name —— 浏览器
            才会把它当表单字段记进「上次输入过的值」。保存按钮走 requestSubmit()，
            这样点保存时表单是真的提交了一次（而不是纯 JS 发请求）。
        -->
        <form ref="regForm" class="reg-body" autocomplete="on" @submit.prevent="submit">
            <div class="reg-grid">
                <!--
                    v1.4.1.12（需求）：标题整项隐藏，不再加载出来（reg_entries.title 字段保留不删）。
                    老数据的标题仍在库 / 列表接口里，只是登记表单不再展示与编辑。
                -->

                <!-- 详情：v1.4.1.3 默认高度改为 2 行；内容超出后自动增高，最高视口 35%（超出内部滚动） -->
                <div class="reg-cell reg-span-6">
                    <span class="reg-cell-label">{{ $t('reg.fieldDetail') }}</span>
                    <el-input
                        ref="detailInput"
                        v-model="form.event"
                        class="reg-plain reg-detail"
                        type="textarea"
                        :autosize="{ minRows: 2 }"
                        maxlength="1000"
                        :placeholder="$t('reg.fieldDetailPh')"
                    />
                </div>

                <!-- 条目 -->
                <div class="reg-cell reg-span-6">
                    <span class="reg-cell-label">{{ $t('reg.fieldItem') }} <em>*</em></span>
                    <el-autocomplete
                        v-model="form.trackerName"
                        class="reg-plain"
                        :fetch-suggestions="queryTracker"
                        :trigger-on-focus="true"
                        :placeholder="$t('reg.fieldItemPh')"
                        clearable
                        maxlength="80"
                        @select="onTrackerPicked"
                        @blur="lockByTrackerName"
                    />
                </div>

                <!--
                    v1.4.1.2（需求）：条目描述 —— 放在「条目」下一行。
                    描述属于条目本身，选中已有条目后跟随锁定（只读），要改去
                    「登记设置 → 条目管理 → 编辑」；新条目则在这里一起填。
                    v1.4.1.3（需求）：默认高度改为 2 行。
                    v1.4.1.12（需求）：改为「条目上该字段为空即可在此设置」——
                    条目已经有描述才锁定，没有就还能在这里补。
                -->
                <div class="reg-cell reg-span-6">
                    <span class="reg-cell-label">{{ $t('reg.fieldDesc') }}</span>
                    <el-input
                        ref="descInput"
                        v-model="form.trackerDesc"
                        class="reg-plain reg-desc"
                        :class="{ 'is-locked': descLocked }"
                        type="textarea"
                        :autosize="{ minRows: 2, maxRows: 5 }"
                        maxlength="500"
                        :readonly="descLocked"
                        :placeholder="descLocked ? $t('reg.fieldDescLockedPh') : $t('reg.fieldDescPh')"
                    />
                </div>

                <!-- 类型 / 性质 -->
                <div class="reg-cell reg-span-3">
                    <span class="reg-cell-label">{{ $t('reg.fieldType') }} <em>*</em></span>
                    <el-select v-model="form.valueType" class="reg-plain reg-full" :disabled="locked">
                        <el-option v-for="t in valueTypes" :key="t.value" :label="$t(t.label)" :value="t.value" />
                    </el-select>
                    <!-- v1.4.1.12（需求）：类型名称后给一句该类型的适用说明（随选择切换） -->
                    <span class="reg-cell-hint reg-type-hint">{{ typeHint }}</span>
                </div>
                <div class="reg-cell reg-span-3">
                    <span class="reg-cell-label">{{ $t('reg.fieldNature') }}</span>
                    <!-- v1.3.5.9：性质属于这条登记，不跟条目冻结 -->
                    <el-select v-model="form.direction" class="reg-plain reg-full">
                        <el-option v-for="n in natures" :key="n.value" :label="$t(n.label)" :value="n.value" />
                    </el-select>
                </div>

                <!-- 主数值 / 份量（v1.4.1.12 需求：「登记数值」改称「主数值」） -->
                <div class="reg-cell reg-span-3">
                    <span class="reg-cell-label">{{ $t('reg.fieldAmount') }} <em>*</em></span>
                    <el-input
                        v-model="form.amount"
                        class="reg-plain"
                        :placeholder="$t('reg.fieldAmountPh')"
                        inputmode="decimal"
                        :disabled="isDuration"
                        @input="onAmountInput"
                        @keydown.enter.prevent
                    />
                </div>
                <div class="reg-cell reg-span-3">
                    <span class="reg-cell-label">{{ $t('reg.fieldQuantity') }} <em>*</em></span>
                    <el-input
                        v-model="form.quantity"
                        class="reg-plain"
                        inputmode="decimal"
                        :placeholder="$t('reg.fieldQuantityPh')"
                        @keydown.enter.prevent
                    />
                </div>

                <!--
                    单位 / 分母
                    v1.4.1.12（需求）：币种输入框移除（reg_entries.currency 列保留，写入空串）。
                    单位恢复成自由输入 —— 时长条目的「时间口径」改由独立的「时长单位」承担，
                    这里的单位回到业务单位（如 分 / 次 的「分」）。
                -->
                <div class="reg-cell reg-span-3">
                    <span class="reg-cell-label">{{ $t('reg.fieldUnit') }}</span>
                    <el-autocomplete
                        v-model="form.unit"
                        class="reg-plain"
                        :fetch-suggestions="(q, cb) => suggestFrom('units', q, cb)"
                        :placeholder="$t('reg.fieldUnitPh')"
                        :disabled="locked"
                        clearable
                        maxlength="24"
                    />
                </div>
                <div class="reg-cell reg-span-3">
                    <span class="reg-cell-label">{{ $t('reg.fieldPortion') }}</span>
                    <el-autocomplete
                        v-model="form.portion"
                        class="reg-plain"
                        :fetch-suggestions="(q, cb) => suggestFrom('portions', q, cb)"
                        :placeholder="$t('reg.fieldPortionPh')"
                        :disabled="locked"
                        clearable
                        maxlength="32"
                    />
                </div>

                <!--
                    v1.4.1.3（需求）：子清单组 —— 名称 / 性质 / 数值 / 份量，可无限添加。
                    v1.4.1.12（需求）：改称「子项数值」，「添加子项」按钮挪到列表末尾的下一行并居中。
                    总数值 = 主行 数值×份量 + Σ(子项 数值×份量)，因此这里每一行都复刻主行的
                    「性质 + 数值 + 份量」三件套，统计端直接把它们当同一类的行加在一起。
                -->
                <div class="reg-cell reg-span-6 reg-sub-block">
                    <div class="reg-sub-head">
                        <span class="reg-cell-label reg-sub-title">{{ $t('reg.subGroupTitle') }}</span>
                        <span class="reg-sub-total">
                            {{ $t('reg.subGroupSum', { v: subGroupSumText }) }}
                        </span>
                    </div>
                    <p class="reg-sub-hint">{{ $t('reg.subGroupHint') }}</p>

                    <!-- v1.4.1.11（需求）：不再显示「还没有子清单组」的空态提示，没有就直接空着 -->
                    <div v-if="form.subGroups.length" class="reg-sub-table">
                        <div class="reg-sub-row reg-sub-row--head">
                            <span>{{ $t('reg.subGroupName') }}</span>
                            <span>{{ $t('reg.fieldNature') }}</span>
                            <span>{{ $t('reg.subGroupAmount') }}</span>
                            <span>{{ $t('reg.fieldQuantity') }}</span>
                            <span></span>
                        </div>
                        <div v-for="(g, gi) in form.subGroups" :key="`sg-${gi}`" class="reg-sub-row">
                            <!--
                                v1.4.1.14（需求）：性质 / 数值两列的左右各画一条淡分隔线。
                                用单元格包一层是为了让线能贯穿整行高度（直接给组件加 border 只有输入框那么高）。
                            -->
                            <div class="reg-sub-cell">
                                <el-input
                                    v-model="g.name"
                                    size="small"
                                    maxlength="60"
                                    :placeholder="$t('reg.subGroupNamePh')"
                                    @keydown.enter.prevent
                                />
                            </div>
                            <div class="reg-sub-cell is-sep">
                                <el-select v-model="g.direction" size="small" @change="() => syncSubSign(gi)">
                                    <el-option v-for="n in natures" :key="`sgn-${n.value}`" :label="$t(n.label)" :value="n.value" />
                                </el-select>
                            </div>
                            <div class="reg-sub-cell is-sep">
                                <el-input
                                    v-model="g.amount"
                                    size="small"
                                    inputmode="decimal"
                                    @input="(v) => onSubAmountInput(gi, v)"
                                    @keydown.enter.prevent
                                />
                            </div>
                            <div class="reg-sub-cell is-sep">
                                <el-input
                                    v-model="g.quantity"
                                    size="small"
                                    inputmode="decimal"
                                    :placeholder="$t('reg.fieldQuantityPh')"
                                    @keydown.enter.prevent
                                />
                            </div>
                            <button type="button" class="reg-sub-del" :title="$t('common.delete')" @click="removeSubGroup(gi)">
                                <font-awesome-icon icon="times" />
                            </button>
                        </div>
                    </div>
                    <!-- v1.4.1.12（需求）：添加按钮独立一行、水平居中 -->
                    <div class="reg-sub-addline">
                        <button type="button" class="reg-sub-add" @click="addSubGroup">
                            <font-awesome-icon icon="plus" />{{ $t('reg.subGroupAdd') }}
                        </button>
                    </div>
                </div>

                <!--
                    v1.4.1.3（需求）：条件判断 —— 条件 / 判断值 / 结果，可无限添加。
                    v1.4.1.12（需求）：结果拆成「结果名 + 结果值 + 单位」三列；
                    列表里的判定结果按三者拼起来显示（如 奖励 + 5 + 元 = 奖励5元）。
                    多条同时命中时取第一组（与后端 verdictOf 同一套规则）。
                    右边的即时预览按当前总数值算一遍，填的时候就能看出会得到什么结果。
                    v1.4.1.9（需求）：选到已存在的条目整段锁定，要改去「登记管理 → 条目管理 → 编辑」。
                    v1.4.1.12（需求）：条目上的条件被清空后，这里重新可编辑。
                -->
                <div class="reg-cell reg-span-6 reg-cond-block">
                    <div class="reg-sub-head">
                        <span class="reg-cell-label reg-sub-title">{{ $t('reg.condTitle') }}</span>
                        <span class="reg-cond-preview">
                            {{ $t('reg.condTotal', { v: totalValueText }) }}
                            <em v-if="verdictPreview">{{ $t('reg.condHit', { r: verdictPreview }) }}</em>
                            <em v-else class="is-none">{{ $t('reg.condNoHit') }}</em>
                        </span>
                        <span v-if="condLocked" class="reg-cond-lock">
                            <font-awesome-icon icon="lock" />{{ $t('reg.condLockedShort') }}
                        </span>
                    </div>
                    <p class="reg-sub-hint">{{ condLocked ? $t('reg.condLocked') : $t('reg.condHint') }}</p>

                    <!-- v1.4.1.11（需求）：不再显示「还没有判断条件」的空态提示，没有就直接空着 -->
                    <div v-if="form.conditions.length" class="reg-sub-table reg-cond-table" :class="{ 'is-locked': condLocked }">
                        <div class="reg-sub-row reg-sub-row--head">
                            <span>{{ $t('reg.condOp') }}</span>
                            <span>{{ $t('reg.condValue') }}</span>
                            <span>{{ $t('reg.condResult') }}</span>
                            <span>{{ $t('reg.condResultValue') }}</span>
                            <span>{{ $t('reg.condResultUnit') }}</span>
                            <span></span>
                        </div>
                        <div v-for="(c, ci) in form.conditions" :key="`cd-${ci}`" class="reg-sub-row">
                            <div class="reg-sub-cell">
                                <el-select v-model="c.op" size="small" :disabled="condLocked">
                                    <el-option v-for="op in conditionOps" :key="`op-${op}`" :label="opLabel(op)" :value="op" />
                                </el-select>
                            </div>
                            <div class="reg-sub-cell is-sep">
                                <el-input
                                    v-model="c.value"
                                    size="small"
                                    inputmode="decimal"
                                    :disabled="condLocked"
                                    @input="(v) => onCondNumberInput(c, 'value', v)"
                                    @keydown.enter.prevent
                                />
                            </div>
                            <div class="reg-sub-cell is-sep">
                                <!-- v1.4.1.14（需求）：结果名 / 结果值 / 单位不再给 placeholder -->
                                <el-input
                                    v-model="c.result"
                                    size="small"
                                    maxlength="40"
                                    :disabled="condLocked"
                                    @keydown.enter.prevent
                                />
                            </div>
                            <div class="reg-sub-cell is-sep">
                                <el-input
                                    v-model="c.resultValue"
                                    size="small"
                                    inputmode="decimal"
                                    :disabled="condLocked"
                                    @input="(v) => onCondNumberInput(c, 'resultValue', v)"
                                    @keydown.enter.prevent
                                />
                            </div>
                            <div class="reg-sub-cell is-sep">
                                <el-input
                                    v-model="c.resultUnit"
                                    size="small"
                                    maxlength="8"
                                    :disabled="condLocked"
                                    @keydown.enter.prevent
                                />
                            </div>
                            <button
                                v-if="!condLocked"
                                type="button"
                                class="reg-sub-del"
                                :title="$t('common.delete')"
                                @click="removeCondition(ci)"
                            >
                                <font-awesome-icon icon="times" />
                            </button>
                            <span v-else class="reg-sub-del is-placeholder"></span>
                        </div>
                    </div>
                    <!-- v1.4.1.12（需求）：添加按钮独立一行、水平居中；锁定态不显示 -->
                    <div v-if="!condLocked" class="reg-sub-addline">
                        <button type="button" class="reg-sub-add" @click="addCondition">
                            <font-awesome-icon icon="plus" />{{ $t('reg.condAdd') }}
                        </button>
                    </div>
                </div>


                <!--
                    v1.4.1.8（需求）：发生时间 / 起始时间 / 截止时间整组移到「发生对象」的上一行。
                    v1.4.1.12（需求）：新增「时长单位」跟在截止时间后面 ——
                      桌面端四项同一行；移动端「发生时间 + 起始时间」一行、「截止时间 + 时长单位」一行。
                    这四项和「跟谁发生」是同一组事件要素，摆在一起填更顺；
                    登记时间（编辑态只读）仍然跟着发生时间走。
                -->
                <div class="reg-cell reg-span-6 reg-time-block">
                    <div class="reg-time-grid">
                        <div class="reg-time-cell">
                            <span class="reg-cell-label">{{ $t('reg.fieldTime') }} <em>*</em></span>
                            <QuickDateTimePicker
                                v-model="form.occurredAt"
                                type="datetime"
                                class="reg-plain reg-date"
                                :popper-class="datePopperClass"
                                :clearable="false"
                                :placeholder="$t('reg.fieldTime')"
                            />
                            <!-- 登记时间：提交时落库，只读展示，任何入口都不允许改 -->
                            <span v-if="isEdit" class="reg-cell-hint">
                                {{ $t('reg.fieldCreatedAt') }} {{ fmtTime(form.createdAt) }}
                            </span>
                        </div>
                        <div class="reg-time-cell">
                            <span class="reg-cell-label">{{ $t('reg.fieldStartAt') }}</span>
                            <QuickDateTimePicker
                                v-model="form.startAt"
                                type="datetime"
                                class="reg-plain reg-date"
                                :popper-class="datePopperClass"
                                clearable
                                :placeholder="$t('reg.fieldOptional')"
                            />
                        </div>
                        <div class="reg-time-cell">
                            <span class="reg-cell-label">
                                {{ $t('reg.fieldDueAt') }}<em v-if="isDuration">*</em>
                            </span>
                            <QuickDateTimePicker
                                v-model="form.dueAt"
                                type="datetime"
                                class="reg-plain reg-date"
                                :popper-class="datePopperClass"
                                :clearable="!isDuration"
                                :placeholder="isDuration ? $t('reg.fieldRequired') : $t('reg.fieldOptional')"
                            />
                        </div>
                        <div class="reg-time-cell">
                            <span class="reg-cell-label">{{ $t('reg.fieldDurationUnit') }}</span>
                            <el-select v-model="form.durationUnit" class="reg-plain reg-full" :disabled="locked">
                                <el-option v-for="u in durUnits" :key="`du-${u.value}`" :label="$t(u.label)" :value="u.value" />
                            </el-select>
                        </div>
                    </div>
                </div>

                <!-- 发生人 / 关联人 -->
                <div class="reg-cell reg-span-3 reg-people-sep">
                    <span class="reg-cell-label">{{ $t('reg.fieldSubject') }}</span>
                    <el-autocomplete
                        v-model="form.subjectName"
                        class="reg-plain"
                        :fetch-suggestions="(q, cb) => suggestFrom('subjects', q, cb)"
                        :placeholder="$t('reg.fieldSubjectPh')"
                        clearable
                        maxlength="40"
                    />
                </div>
                <div class="reg-cell reg-span-3">
                    <span class="reg-cell-label">{{ $t('reg.fieldRelated') }}</span>
                    <el-autocomplete
                        v-model="form.relatedName"
                        class="reg-plain"
                        :fetch-suggestions="(q, cb) => suggestFrom('related', q, cb)"
                        :placeholder="$t('reg.fieldRelatedPh')"
                        clearable
                        maxlength="40"
                    />
                </div>

                <!--
                    v1.4.1.7（需求）：位置（原「地点」）挪到「标签」的下一行，
                    数据仍落共用的 locations 字典，候选走两段式：
                    聚焦未输入只给登记这一类，输入后跨全实例所有类型。
                    v1.4.1.13（需求）：顺序调整为「发生对象 / 关联对象 → 位置 → 标记 → 标签」。
                -->
                <div class="reg-cell reg-span-6">
                    <span class="reg-cell-label">{{ $t('reg.fieldPlace') }}</span>
                    <el-autocomplete
                        v-model="form.placeName"
                        class="reg-plain"
                        :fetch-suggestions="(q, cb) => suggestFrom('places', q, cb)"
                        :placeholder="$t('reg.fieldPlacePh')"
                        clearable
                        maxlength="80"
                    />
                </div>

                <!--
                    v1.4.1.4（需求）：标记 —— 直接复刻「发布瞬间」的标记，
                    el-autocomplete 可手输 / 可查历史 / 可直选，单值，落 markers 表
                    （type=register，按「用户 + 实例 + 内容类型」隔离）。
                    v1.4.1.7（需求）：整行从「标签」下方移到「条件判断」的下一行。
                    v1.4.1.8（需求）：再挪到「位置」的下一行，成为表单最后一项。
                    v1.4.1.13（需求）：标签移到本行下面 —— 顺序变成「位置 → 标记 → 标签」。
                -->
                <div class="reg-cell reg-span-6">
                    <span class="reg-cell-label">{{ $t('reg.fieldMarker') }}</span>
                    <el-autocomplete
                        v-model="form.marker"
                        class="reg-plain reg-full"
                        :fetch-suggestions="(q, cb) => suggestFrom('markers', q, cb)"
                        :trigger-on-focus="true"
                        :placeholder="$t('reg.fieldMarkerPh')"
                        clearable
                        maxlength="120"
                    >
                        <template #prefix>
                            <font-awesome-icon icon="highlighter" class="reg-marker-icon" />
                        </template>
                    </el-autocomplete>
                </div>

                <!-- v1.4.1.13（需求）：标签放到「标记」行的下一行（空格与回车都能确认） -->
                <div class="reg-cell reg-span-6">
                    <span class="reg-cell-label">{{ $t('reg.fieldTags') }}</span>
                    <el-select
                        v-model="form.tags"
                        class="reg-plain reg-full"
                        multiple
                        filterable
                        remote
                        allow-create
                        default-first-option
                        :reserve-keyword="false"
                        :remote-method="searchTags"
                        :loading="tagSearching"
                        :placeholder="$t('reg.fieldTagsPh')"
                        @visible-change="onTagVisible"
                        @keydown="onTagKeydown"
                    >
                        <el-option v-for="t in tagOptions" :key="t" :label="t" :value="t" />
                    </el-select>
                </div>
            </div>

            <!--
                v1.3.5.9：附件改成缩略图网格，放在按钮行【上方】。
                加载方式与瞬间编辑页一致：后端给 url / thumbUrl / mediaKind，
                图片直接显示缩略图，视频 / 音频 / 其它给图标 + 文件名。
            -->
            <div v-if="attachmentViews.length" class="reg-assets">
                <div v-for="(a, i) in attachmentViews" :key="a.fileId + '-' + i" class="reg-asset">
                    <el-image
                        v-if="a.mediaKind === 'image' && (a.thumbUrl || a.url)"
                        class="reg-asset-img"
                        :src="a.thumbUrl || a.url"
                        :preview-src-list="[a.url || a.thumbUrl]"
                        fit="cover"
                        preview-teleported
                    />
                    <!-- v1.3.5.10：视频抽首帧当缩略图，抽不到才退回胶片图标 -->
                    <img
                        v-else-if="a.mediaKind === 'video' && posters[a.fileId]"
                        class="reg-asset-img reg-asset-video"
                        :src="posters[a.fileId]"
                        alt=""
                    />
                    <span v-else class="reg-asset-cover">
                        <font-awesome-icon :icon="a.mediaKind === 'video' ? 'film' : (a.mediaKind === 'audio' ? 'music' : 'file')" />
                        <span class="reg-asset-name">{{ a.originalName || a.name || a.fileId }}</span>
                    </span>
                    <span v-if="a.mediaKind === 'video' && posters[a.fileId]" class="reg-asset-play">
                        <font-awesome-icon icon="play" />
                    </span>
                    <button type="button" class="reg-asset-del" :title="$t('common.delete')" @click.stop="removeAttachment(i)">
                        <font-awesome-icon icon="times" />
                    </button>
                </div>
            </div>

            <!--
                v1.3.5.8：附件四按钮移到表格外（需求：不要显示在边框内）。
                移动端一行不换行，靠左右滑动查看（左右外边距收小）。
            -->
            <div class="reg-file-btns">
                <el-button size="small" @click="pickerVisible = true">
                    <font-awesome-icon icon="images" class="reg-btn-icon" />{{ $t('reg.selectFile') }}
                </el-button>
                <el-button size="small" :loading="uploading" @click="pickLocalFile">
                    <font-awesome-icon icon="upload" class="reg-btn-icon" />{{ $t('notes.uploadLocal') }}
                </el-button>
                <el-button size="small" :loading="uploading" @click="extractLink">
                    <font-awesome-icon icon="link" class="reg-btn-icon" />{{ $t('reg.btnLinkData') }}
                </el-button>
                <el-button size="small" @click="openDocPicker">
                    <font-awesome-icon icon="file-lines" class="reg-btn-icon" />{{ $t('reg.btnMountDoc') }}
                </el-button>
                <input ref="fileInput" type="file" class="reg-file-input" multiple @change="onLocalFilesChosen" />
            </div>
            <div v-if="docTitle" class="reg-attach-list">
                <span class="reg-attach-item">
                    <font-awesome-icon icon="file-lines" class="reg-attach-icon" />
                    <span class="reg-attach-name">{{ docTitle }}</span>
                    <button type="button" class="reg-attach-del" @click="clearDoc">×</button>
                </span>
            </div>
        </form>

            <!-- 底部按钮行：与顶栏同一组动作，长表单滚到底不用再往上找 -->
            <div class="reg-footer">
                <!-- v1.3.5.8：附件数量放在「取消」左侧，没有附件时不显示 -->
                <span v-if="form.attachments.length" class="reg-attach-count">
                    {{ $t('reg.attachCount', { n: form.attachments.length }) }}
                </span>
                <el-button size="small" @click="goBack">{{ $t('common.cancel') }}</el-button>
                <el-button size="small" type="primary" :loading="saving" @click="requestSubmit">{{ $t('common.save') }}</el-button>
            </div>
            </div>
        </div>

        <FilePickerDialog
            v-model="pickerVisible"
            :instance-id="instanceId"
            upload-kind="register"
            @confirm="onPickedFiles"
        />

        <!-- 本地上传 / 链接提取共用的目标选择（与瞬间发布页同一个组件） -->
        <UploadTargetDialog
            v-model="targetVisible"
            :busy="uploading"
            :hint="uploadHint"
            :prefill="uploadPrefill"
            @confirm="onTargetConfirm"
        />

        <!-- 挂载文档：从笔记里挑一篇 -->
        <el-dialog v-model="docPickerVisible" :title="$t('reg.addDoc')" width="460px" append-to-body class="reg-doc-dialog">
            <el-input v-model="docKeyword" size="small" clearable :placeholder="$t('reg.searchDoc')" />
            <div v-loading="docLoading" class="reg-doc-list">
                <button
                    v-for="d in filteredDocs"
                    :key="d.id"
                    type="button"
                    class="reg-doc-item"
                    @click="pickDoc(d)"
                >
                    <font-awesome-icon icon="file-lines" class="reg-doc-icon" />
                    <span class="reg-doc-title">{{ d.title || $t('reg.untitled') }}</span>
                </button>
                <p v-if="!docLoading && !filteredDocs.length" class="reg-doc-empty">{{ $t('reg.noDoc') }}</p>
            </div>
        </el-dialog>
    </div>
</template>

<script>
import fetchWithAuth from '@/utils/fetchWithAuth';
import { videoPoster } from '@/utils/videoPoster';
import DashboardTabs from '@/components/DashboardTabs.vue';
import FilePickerDialog from '@/components/notes/FilePickerDialog.vue';
import UploadTargetDialog from '@/components/upload/UploadTargetDialog.vue';
import { defaultUploadFolder, uploadOne, importUrlToBed } from '@/utils/uploadTarget';

/*
 * v1.4.1.14（需求）：移除「单价」类型 —— 存量本身就能记录单价信息
 * （数值 × 份量），多一个同义类型只会让人不知道该选哪个。
 * 库里没有 price 类型的历史数据（已核对），所以直接摘掉，不需要做映射。
 */
const VALUE_TYPES = [
    { value: 'flow', label: 'reg.typeFlow', hint: 'reg.typeHintFlow' },
    { value: 'stock', label: 'reg.typeStock', hint: 'reg.typeHintStock' },
    { value: 'count', label: 'reg.typeCount', hint: 'reg.typeHintCount' },
    { value: 'duration', label: 'reg.typeDuration', hint: 'reg.typeHintDuration' },
    { value: 'ratio', label: 'reg.typeRatio', hint: 'reg.typeHintRatio' },
];

/**
 * v1.4.1.12（需求）：时长单位六选一（默认「时」），落 reg_trackers.durationUnit。
 * 与后端 REG_DUR_UNITS / DUR_UNIT_LABEL 一一对应。
 */
const DUR_UNITS = [
    { value: '时', label: 'reg.durUnitHour' },
    { value: '分', label: 'reg.durUnitMinute' },
    { value: '秒', label: 'reg.durUnitSecond' },
    { value: '天', label: 'reg.durUnitDay' },
    { value: '月', label: 'reg.durUnitMonth' },
    { value: '年', label: 'reg.durUnitYear' },
];

/** 时长单位 → 毫秒（与后端 DUR_UNIT_MS 同一套：月 30 天、年 365 天） */
const DUR_UNIT_MS = {
    时: 3600000,
    分: 60000,
    秒: 1000,
    天: 86400000,
    月: 2592000000,
    年: 31536000000,
};

/** v1.3.5.8：性质（落 reg_trackers.direction） */
const NATURES = [
    { value: 0, label: 'reg.natureNone' },
    { value: -1, label: 'reg.natureExpense' },
    { value: 1, label: 'reg.natureIncome' },
];

/** v1.4.1.3：条件判断支持的六种比较（与后端 REG_CONDITION_OPS 一一对应） */
/** v1.4.1.11（需求）：`>=` 排到 `>` 前面，作为下拉的第一项（新加条件也默认用它） */
const CONDITION_OPS = ['>=', '>', '=', '<=', '<', '!='];

/** 数值字符串 → 数字（去逗号 / 空格；非法给 0） */
const numOf = (v) => {
    const n = Number(String(v === undefined || v === null ? '' : v).replace(/[,\s]/g, ''));
    return Number.isFinite(n) ? n : 0;
};

const emptyForm = () => ({
    id: '',
    trackerId: '',
    trackerName: '',
    /* v1.3.5.9：之前漏了这个键，编辑态还漏了回填，标题才会「填了却看不到」 */
    title: '',
    valueType: 'flow',
    /* 性质：0 无 / -1 减出 / 1 增进 */
    direction: 0,
    event: '',
    /* v1.4.1.2（需求）：条目描述 —— 选到已有条目时跟随条目锁定并回填 */
    trackerDesc: '',
    occurredAt: Date.now(),
    startAt: null,
    dueAt: null,
    /* v1.4.1.12：时长单位（时 / 分 / 秒 / 天 / 月 / 年），默认「时」，跟随条目锁定 */
    durationUnit: '时',
    subjectName: '',
    relatedName: '',
    placeName: '',
    amount: '',
    quantity: '1',
    /* v1.4.1.3：子清单组（名称 / 性质 / 数值 / 份量）与条件判断（条件 / 判断值 / 结果） */
    subGroups: [],
    conditions: [],
    unit: '',
    portion: '',
    /* v1.3.5.8：币种默认「无」（'NONE' 只是表单哨兵，落库写成空串） */
    currency: 'NONE',
    tags: [],
    /* v1.4.1.4（需求）：标记 —— 单值，落 markers 表（type=register） */
    marker: '',
    attachments: [],
    docNoteId: '',
    /* 登记时间：提交时由后端落库，前端只做只读展示 */
    createdAt: 0,
});

/** 每个提交字段都去首尾空格（需求原文点名了标题 / 条目 / 发生人 / 关联人 / 单位 / 分母） */
const trimText = (v) => String(v === undefined || v === null ? '' : v).trim();

export default {
    name: 'RegEntryPage',
    components: { DashboardTabs, FilePickerDialog, UploadTargetDialog },
    data() {
        return {
            form: emptyForm(),
            valueTypes: VALUE_TYPES,
            durUnits: DUR_UNITS,
            natures: NATURES,
            conditionOps: CONDITION_OPS,
            saving: false,
            uploading: false,
            /** v1.4.1.3：路由带入的实例 / 待编辑记录 */
            instanceId: '',
            entryId: '',
            entry: null,
            /** 新建时预设的条目名（/reg/new?tracker=xxx） */
            presetTracker: '',
            loading: false,
            locked: false,
            /**
             * v1.4.1.12（需求）：描述 / 条件改为「条目上该字段为空即可设置」——
             * 只看条目原来有没有值，不再看是不是第一次创建。
             */
            descLocked: false,
            /**
             * v1.4.1.4（需求）：条目已定义过「条件判断」时，登记表单里的条件区块
             * 整段锁定不可编辑（要改去「条目管理 → 编辑」）。
             * v1.4.1.12：条目上的条件被清空后自动解锁。
             */
            condLocked: false,
            /** 条目候选还没拉回来之前不联动，避免把编辑态的口径冲掉 */
            ready: false,
            trackers: [],
            trackerCache: {},
            candidates: { places: [], subjects: [], related: [], units: [], portions: [], tags: [], markers: [] },
            /** v1.4.1.6：位置候选「输入后跨类型搜索」的结果缓存（key = 小写关键字） */
            placesCache: {},
            /** v1.4.1.14：标记候选的两段式缓存（key = 小写关键字；空串 = 登记分类） */
            markerCache: {},
            /** v1.4.1.14：标签候选远程搜索的 loading（只影响下拉里的转圈） */
            tagSearching: false,
            /** v1.4.1.14：标签候选 —— 从 computed 改成数据字段（remote 搜索要能整体替换） */
            tagOptions: [],
            pickerVisible: false,
            /** v1.3.5.9：附件视图（与瞬间编辑页同形：fileId / url / thumbUrl / mediaKind） */
            attachmentViews: [],
            /** 附件 id → 视图，选文件 / 上传 / 编辑回填时缓存，避免重复请求 */
            attachMap: {},
            /** v1.3.5.10：视频首帧（fileId → dataURL） */
            posters: {},
            targetVisible: false,
            uploadPrefill: {},
            uploadHint: '',
            pendingFiles: [],
            pendingLink: '',
            docPickerVisible: false,
            docLoading: false,
            docKeyword: '',
            docList: [],
            docTitle: '',
            datePopperClass: 'reg-date-popper--center',
        };
    },
    computed: {
        isEdit() { return !!this.entryId; },
        /* v1.4.1.3：子清单组合计（与统计端同一套：数值 × 份量，性质已在输入时定好符号） */
        subGroupTotal() {
            return (this.form.subGroups || []).reduce((sum, g) => {
                const qty = numOf(g.quantity) === 0 ? 1 : numOf(g.quantity);
                return sum + numOf(g.amount) * qty;
            }, 0);
        },
        subGroupSumText() {
            const v = Math.round(this.subGroupTotal * 10000) / 10000;
            return String(v);
        },
        /**
         * 本条登记的总数值（含子清单组）。
         * 时长类型按「截止 - 起始（无起始用发生时间，再无用登记时间）」换算，
         * 单位取「时长单位」，与登记管理页 / 我的发布列表完全同一套口径。
         */
        totalValue() {
            const sub = this.subGroupTotal;
            if (this.isDuration) {
                const due = this.form.dueAt ? new Date(this.form.dueAt).getTime() : 0;
                if (!due) return Math.round(sub * 10000) / 10000;
                const start = this.form.startAt ? new Date(this.form.startAt).getTime() : 0;
                const occurred = this.form.occurredAt ? new Date(this.form.occurredAt).getTime() : 0;
                const created = Number(this.form.createdAt) || 0;
                const base = [start, occurred, created].find((t) => !!t) || 0;
                if (!base) return Math.round(sub * 10000) / 10000;
                /* v1.4.1.12：按「时长单位」换算（时 / 分 / 秒 / 天 / 月 / 年，与后端 DUR_UNIT_MS 一致） */
                const per = DUR_UNIT_MS[String(this.form.durationUnit || '')] || DUR_UNIT_MS['时'];
                return Math.round(((due - base) / per + sub) * 10000) / 10000;
            }
            const qty = numOf(this.form.quantity) === 0 ? 1 : numOf(this.form.quantity);
            return Math.round((numOf(this.form.amount) * qty + sub) * 10000) / 10000;
        },
        totalValueText() {
            return String(this.totalValue);
        },
        /** v1.4.1.12（需求）：类型选择框下方的一句说明 */
        typeHint() {
            const hit = VALUE_TYPES.find((t) => t.value === String(this.form.valueType || ''));
            return this.$t(hit ? hit.hint : 'reg.typeHintFlow');
        },
        /**
         * 条件判断的即时结果：按顺序取**第一个**命中的（与后端 verdictOf 一致）。
         * v1.4.1.9（需求）：多条同时命中改为以第一组为准。
         * v1.4.1.12：结果显示为「结果名 + 结果值 + 单位」。
         */
        verdictPreview() {
            const total = this.totalValue;
            for (const c of this.form.conditions || []) {
                if (!String(c.result || '').trim()) continue;
                const v = numOf(c.value);
                let ok = false;
                if (c.op === '>') ok = total > v;
                else if (c.op === '>=') ok = total >= v;
                else if (c.op === '=') ok = total === v;
                else if (c.op === '<=') ok = total <= v;
                else if (c.op === '<') ok = total < v;
                else if (c.op === '!=') ok = total !== v;
                if (ok) return this.condResultTextOf(c);
            }
            return '';
        },
        filteredDocs() {
            const q = String(this.docKeyword || '').trim().toLowerCase();
            if (!q) return this.docList;
            return this.docList.filter((d) => String(d.title || '').toLowerCase().includes(q));
        },
        unitOptions() { return this.candidates.units || []; },
        /** v1.4.1.1（需求）：类型=时长时，截止时间必填、数值锁 0、单位锁「天」 */
        isDuration() {
            return String(this.form.valueType || '') === 'duration';
        },
        portionOptions() { return this.candidates.portions || []; },
    },
    watch: {
        /*
         * 不挂 @input：el-autocomplete 并不会把内部输入透传成组件的 input 事件，
         * 监听 v-model 的变化才是唯一可靠的入口（手输、下拉选择、清空都会走到）。
         */
        'form.trackerName'() {
            if (this.ready) this.onTrackerInput();
        },
        /**
         * v1.3.5.9：性质决定数值符号。
         *   1（收入）→ 只能正数；-1（支出）→ 只能负数；0（无）→ 想填什么填什么。
         * 切性质时把已经输入的数值直接掰过来（需求点名的行为）。
         */
        'form.direction'() {
            this.syncAmountSign();
        },
        /**
         * v1.4.1.1（需求）：类型选「时长」时，主数值固定 0，
         * 切走时把用户原来的输入还原，不至于把别的类型的数值清掉。
         * v1.4.1.12：时长的时间口径由独立的「时长单位」承担，
         * 这里的「单位」恢复成业务单位（如 分 / 次），不再跟着类型改写。
         */
        'form.valueType'(next, prev) {
            if (!this.ready) return;
            if (next === 'duration' && prev !== 'duration') {
                this._prevAmount = this.form.amount;
                this.form.amount = '0';
                return;
            }
            if (prev === 'duration' && next !== 'duration') {
                this.form.amount = this._prevAmount === undefined ? '' : this._prevAmount;
            }
        },
    },
    /* v1.4.1.3：页面一进来就按路由参数装载（新建 / 编辑两条路径统一走 bootstrap） */
    mounted() {
        this.bootstrap();
    },
    methods: {
        /**
         * 条件结果的展示文本：结果名 + 结果值 + 单位（与后端 condResultText 一致）。
         * v1.4.1.13：带参函数必须放 methods —— 放进 computed 会被当成 getter 求值，
         * 求值后变成 undefined，verdictPreview 一调就抛「is not a function」，
         * 整个编辑页因此渲染失败（白屏）。
         */
        condResultTextOf(c) {
            const name = String((c && c.result) || '').trim();
            if (!name) return '';
            const raw = c.resultValue;
            const hasVal = !(raw === undefined || raw === null || String(raw).trim() === '');
            const val = hasVal ? String(Math.round(numOf(raw) * 10000) / 10000) : '';
            const unit = String((c && c.resultUnit) || '').trim();
            return `${name}${val}${unit}`;
        },
        /**
         * v1.4.1.3：页面入口 —— 路由参数决定是新建还是编辑。
         *   /reg/new?instanceId=xxx&tracker=条目名
         *   /reg/edit/:id?instanceId=xxx
         * 实例优先取 URL（调用方带过来的就是它当时看到的实例），没有才用本地存的。
         */
        async bootstrap() {
            const q = this.$route.query || {};
            let inst = String(q.instanceId || '');
            if (!inst) {
                try { inst = localStorage.getItem('gohub_instance_id') || ''; } catch (e) { inst = ''; }
            }
            this.instanceId = inst;
            this.entryId = String(this.$route.params?.id || '');
            this.presetTracker = String(q.tracker || '');
            if (this.entryId) {
                this.loading = true;
                try {
                    const res = await fetchWithAuth(`/api/reg/entries/${encodeURIComponent(this.entryId)}`);
                    const data = await res.json().catch(() => null);
                    if (!res.ok || !data || data.success === false) {
                        throw new Error((data && data.message) || this.$t('common.failed'));
                    }
                    this.entry = data;
                } catch (e) {
                    this.$message.error(e.message || this.$t('common.failed'));
                    this.goBack();
                    return;
                } finally {
                    this.loading = false;
                }
            }
            await this.init();
        },
        /** 返回：优先回调用方给的 back，其次浏览器后退，最后落到登记管理页 */
        goBack() {
            const back = String(this.$route.query.back || '');
            if (back) {
                this.$router.push(back).catch(() => {});
                return;
            }
            if (window.history.length > 1) this.$router.back();
            else this.$router.push('/reg').catch(() => {});
        },
        /* ── v1.4.1.3：子清单组 ───────────────────────────────── */
        addSubGroup() {
            /* v1.4.1.9（需求）：子清单组可添加无限数量（原 50 条上限去掉） */
            this.form.subGroups.push({ name: '', direction: 0, amount: '', quantity: '1' });
        },
        removeSubGroup(i) {
            this.form.subGroups.splice(i, 1);
        },
        /** 子行切换性质：把已填数值的符号掰过来（与主行同一套规则） */
        syncSubSign(i) {
            const g = this.form.subGroups[i];
            if (!g) return;
            const n = numOf(g.amount);
            if (!g.amount || !Number.isFinite(n)) return;
            if (Number(g.direction) === 1) g.amount = String(Math.abs(n));
            else if (Number(g.direction) === -1) g.amount = `-${Math.abs(n)}`;
        },
        /** 子行数值输入约束：最多 4 位小数，符号按性质 */
        onSubAmountInput(i, v) {
            const g = this.form.subGroups[i];
            if (!g) return;
            const neg = String(v || '').trim().startsWith('-');
            let str = String(v === undefined || v === null ? '' : v).replace(/[^\d.]/g, '');
            const dot = str.indexOf('.');
            if (dot >= 0) str = `${str.slice(0, dot)}.${str.slice(dot + 1).replace(/\./g, '').slice(0, 4)}`;
            const dir = Number(g.direction) || 0;
            let next = str;
            if (dir === 1) next = str;
            else if (dir === -1) next = str ? `-${str}` : (neg ? '-' : '');
            else next = `${neg && str ? '-' : ''}${str}`;
            if (next !== v) g.amount = next;
        },
        /* ── v1.4.1.3：条件判断 ───────────────────────────────── */
        addCondition() {
            /*
             * v1.4.1.9（需求）：条件判断组可添加无限数量 ——
             * 原来的 20 条上限（前端拦截 + 后端截断）一并去掉。
             * v1.4.1.11（需求）：默认条件改为 `>=`（比 `>` 更常用，避免漏掉「刚好等于」）。
             */
            this.form.conditions.push({ op: '>=', value: '', result: '', resultValue: '', resultUnit: '' });
        },
        removeCondition(i) {
            this.form.conditions.splice(i, 1);
        },
        /**
         * v1.4.1.12（需求）：判断值 / 结果值只允许正负号 + 数字 + 最多 4 位小数。
         * 输入过程中不强行补 0，只做非法字符剔除与小数位截断，避免打断手输。
         */
        onCondNumberInput(c, key, v) {
            if (!c) return;
            const neg = String(v || '').trim().startsWith('-');
            let str = String(v === undefined || v === null ? '' : v).replace(/[^\d.]/g, '');
            const dot = str.indexOf('.');
            if (dot >= 0) str = `${str.slice(0, dot)}.${str.slice(dot + 1).replace(/\./g, '').slice(0, 4)}`;
            const next = `${neg && str ? '-' : ''}${str}`;
            if (next !== v) c[key] = next;
        },
        /** 运算符的展示名：等于 / 不等于这类给中文，符号类直接用符号 */
        opLabel(op) {
            if (op === '=') return this.$t('reg.opEq');
            if (op === '!=') return this.$t('reg.opNe');
            return op;
        },
        async init() {
            this.form = emptyForm();
            this.locked = false;
            this.condLocked = false;
            this.ready = false;
            this.attachMap = {};
            this.attachmentViews = [];
            /* v1.4.1.14：换一条记录时清掉上一轮的标记 / 标签候选缓存 */
            this.markerCache = {};
            this.placesCache = {};
            this.tagOptions = [];
            this.docTitle = '';
            this.pendingFiles = [];
            this.pendingLink = '';
            if (this.entry && this.entry.id) {
                const e = this.entry;
                const tracker = e.tracker || null;
                this.form = {
                    id: e.id,
                    trackerId: e.trackerId || (tracker ? tracker.id : '') || '',
                    trackerName: e.trackerName || (tracker ? tracker.name : '') || '',
                    /* v1.4.1.2：条目描述跟着条目走（编辑态只读展示） */
                    trackerDesc: e.trackerDesc || (tracker ? tracker.desc : '') || '',
                    valueType: e.valueType || (tracker ? tracker.valueType : '') || 'flow',
                    /* v1.3.5.9：性质读这条记录自己的（老数据可能没给，回落 0） */
                    direction: [-1, 0, 1].includes(Number(e.direction)) ? Number(e.direction) : 0,
                    /* v1.3.5.9 修复：编辑态一直漏了 title，导致「填写了标题，点修改却是空的」 */
                    title: e.title || '',
                    event: e.event || '',
                    occurredAt: e.occurredAt ? new Date(e.occurredAt) : new Date(),
                    startAt: e.startAt ? new Date(e.startAt) : null,
                    dueAt: e.dueAt ? new Date(e.dueAt) : null,
                    /* v1.4.1.12：时长单位跟着条目走（老数据没这一列时按「时」） */
                    durationUnit: this.normDurUnit(tracker && tracker.durationUnit),
                    subjectName: e.subjectName || '',
                    relatedName: e.relatedName || '',
                    placeName: e.placeName || '',
                    amount: e.amount === 0 || e.amount ? String(Math.round(Number(e.amount) * 10000) / 10000) : '',
                    quantity: e.quantity === 0 || e.quantity ? String(e.quantity) : '1',
                    /* v1.4.1.3：子清单组 / 条件判断（接口已解析成数组；数值转字符串给输入框） */
                    subGroups: (Array.isArray(e.subGroups) ? e.subGroups : []).map((g) => ({
                        name: String(g.name || ''),
                        direction: [-1, 0, 1].includes(Number(g.direction)) ? Number(g.direction) : 0,
                        amount: g.amount || g.amount === 0 ? String(g.amount) : '',
                        quantity: g.quantity === 0 || g.quantity ? String(g.quantity) : '1',
                    })),
                    /*
                     * v1.4.1.11（需求）：条件判断只认条目表（reg_trackers.conditions）。
                     * 登记表上的旧快照已清空、后端也不再回落，这里直接从条目取，
                     * 不再「先读快照再等条目覆盖」。
                     */
                    conditions: (tracker && Array.isArray(tracker.conditions) ? tracker.conditions : []).map((c) => ({
                        op: CONDITION_OPS.includes(String(c.op)) ? String(c.op) : '>=',
                        value: c.value === 0 || c.value ? String(c.value) : '',
                        result: String(c.result || ''),
                        resultValue: c.resultValue === 0 || c.resultValue ? String(c.resultValue) : '',
                        resultUnit: String(c.resultUnit || ''),
                    })),
                    unit: e.unit || (tracker ? tracker.unit : '') || '',
                    portion: e.portion || (tracker ? tracker.portion : '') || '',
                    /* v1.4.1.12：币种输入框已移除，老记录保留原值（不再在表单里改） */
                    currency: e.currency ? String(e.currency) : 'NONE',
                    tags: Array.isArray(e.tags) ? e.tags.slice() : [],
                    /* v1.4.1.4：标记（后端 entryView 给 markerName） */
                    marker: String(e.markerName || e.marker || ''),
                    attachments: Array.isArray(e.attachments) ? e.attachments.slice() : [],
                    docNoteId: e.docNoteId || '',
                    createdAt: Number(e.createdAt) || 0,
                };
                /* 编辑态：口径本来就是这一条条目的，直接锁住，但不用条目的值覆盖记录里的快照 */
                this.locked = !!this.form.trackerId;
                /*
                 * v1.4.1.12（需求）：描述 / 条件判断改为「条目上该字段为空即可在这里设置」。
                 * 编辑态同样适用 —— 条目原本没描述 / 没条件，就还能补；
                 * 一旦条目上已有值，整段锁定，要改去「条目管理 → 编辑条目」。
                 */
                this.descLocked = !!this.form.trackerId && !!String(this.form.trackerDesc || '').trim();
                this.condLocked = !!this.form.trackerId && this.form.conditions.length > 0;
                /* v1.3.5.9：列表接口已经把附件解析成视图（含缩略图），直接放进缓存 */
                for (const a of Array.isArray(e.attachmentViews) ? e.attachmentViews : []) {
                    if (a && a.fileId) this.attachMap[a.fileId] = a;
                }
                this.loadAttachmentViews();
                if (e.docNoteId) this.docTitle = e.docTitle || e.docNoteId;
            } else {
                const preset = String(this.presetTracker || '').trim();
                if (preset) {
                    this.form.trackerName = preset;
                    this.lockByTrackerName();
                }
            }
            await Promise.all([this.loadTrackers(), this.loadCandidates()]);
            /*
             * v1.4.1.2：列表里的 entry.tracker 可能没带 desc（旧缓存 / 旧接口），
             * 回填以条目表这一份为准，避免编辑态描述框空着。
             */
            if (this.isEdit && this.form.trackerId && !this.form.trackerDesc) {
                const t = this.trackers.find((x) => String(x.id) === String(this.form.trackerId));
                if (t) this.form.trackerDesc = String(t.desc || '');
            }
            this.ready = true;
            if (!this.isEdit && this.form.trackerName) this.lockByTrackerName();
            this.scrollToTop();
            this.resizeTextareas();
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
        async loadCandidates() {
            try {
                const qs = new URLSearchParams({ instanceId: this.instanceId || '' });
                const res = await fetchWithAuth(`/api/reg/candidates?${qs.toString()}`);
                const data = await res.json().catch(() => null);
                if (data) {
                    this.candidates = {
                        places: [], subjects: [], related: [], units: [], portions: [], tags: [], markers: [], ...data,
                    };
                    /* v1.4.1.14：标签候选改为数据字段（remote 搜索会整体替换），这里先灌入登记分类这一批 */
                    this.tagOptions = (this.candidates.tags || []).slice();
                }
            } catch (e) {
                /* 候选失败不阻断表单 */
            }
        },
        /**
         * v1.3.5.9：把 attachments（files.id 数组）映射成可渲染的视图。
         * 缓存里没有的（例如从旧列表进来的、只存了 id 的老数据）再向后端补一次；
         * 拿不到也不报错 —— 退化成「第 n 个附件」的文件图标，不让表单崩。
         */
        loadAttachmentViews() {
            const ids = (this.form.attachments || []).slice(0, 30);
            this.attachmentViews = ids.map((id, i) => this.attachMap[id] || {
                fileId: id,
                url: '',
                thumbUrl: '',
                name: '',
                originalName: this.$t('reg.attachFallback', { n: i + 1 }),
                mediaKind: 'file',
            });
            const missing = ids.filter((id) => !this.attachMap[id]);
            if (missing.length) this.fetchAttachmentViews(missing);
            this.loadVideoPosters();
        },
        /** v1.3.5.10：附件里的视频抽首帧（按 fileId 缓存，失败就保留胶片图标） */
        loadVideoPosters() {
            for (const a of this.attachmentViews || []) {
                if (a.mediaKind !== 'video' || this.posters[a.fileId]) continue;
                videoPoster(a.url).then((dataUrl) => {
                    if (dataUrl) this.posters = { ...this.posters, [a.fileId]: dataUrl };
                }).catch(() => {});
            }
        },
        async fetchAttachmentViews(ids) {
            try {
                const qs = new URLSearchParams({ ids: ids.join(',') });
                const res = await fetchWithAuth(`/api/reg/attachments?${qs.toString()}`);
                const list = await res.json().catch(() => []);
                for (const a of Array.isArray(list) ? list : []) {
                    if (a && a.fileId) this.attachMap[a.fileId] = a;
                }
                const cur = (this.form.attachments || []).slice(0, 30);
                this.attachmentViews = cur.map((id, i) => this.attachMap[id] || {
                    fileId: id,
                    url: '',
                    thumbUrl: '',
                    originalName: this.$t('reg.attachFallback', { n: i + 1 }),
                    mediaKind: 'file',
                });
            } catch (e) {
                /* 补图失败就保留占位 */
            }
        },
        /* ── 条目 ─────────────────────────────────────────────── */
        /** 条目候选：登记自己的条目表（按最近使用排序，后端已排好） */
        async queryTracker(q, cb) {
            const key = String(q || '').trim().toLowerCase();
            if (this.trackerCache[key]) {
                cb(this.trackerCache[key]);
                return;
            }
            const list = this.trackers
                .filter((t) => !key || String(t.name || '').toLowerCase().includes(key))
                .slice(0, 20)
                .map((t) => ({ value: t.name, tracker: t }));
            this.trackerCache[key] = list;
            cb(list);
        },
        onTrackerPicked(item) {
            if (item && item.tracker) this.applyTracker(item.tracker);
        },
        /** 手输名称恰好等于已有条目时也锁定口径；改成别的名字则解锁 */
        onTrackerInput() {
            const name = trimText(this.form.trackerName);
            const hit = this.trackers.find((t) => String(t.name) === name);
            if (hit) {
                if (hit.id !== this.form.trackerId) this.applyTracker(hit);
                return;
            }
            this.form.trackerId = '';
            this.locked = false;
            /* v1.4.1.2：条目名改成一条新条目时，不把上一条的描述带过去 */
            this.form.trackerDesc = '';
            this.descLocked = false;
            /* v1.4.1.4：换成新条目 → 条件区块解锁并清空（条件属于条目，不跟着名字走） */
            this.condLocked = false;
            this.form.conditions = [];
        },
        lockByTrackerName() {
            const name = trimText(this.form.trackerName);
            if (!name) {
                this.form.trackerId = '';
                this.locked = false;
                this.descLocked = false;
                this.condLocked = false;
                this.form.conditions = [];
                return;
            }
            const hit = this.trackers.find((t) => String(t.name) === name);
            if (hit) {
                if (hit.id !== this.form.trackerId) this.applyTracker(hit);
                return;
            }
            this.form.trackerId = '';
            this.locked = false;
            /* v1.4.1.2：同上 —— 解除锁定即视为新条目，描述重新输入 */
            this.form.trackerDesc = '';
            this.descLocked = false;
            /* v1.4.1.4：同上 —— 新条目条件重新定义 */
            this.condLocked = false;
            this.form.conditions = [];
        },
        /** v1.4.1.12：时长单位归一（非法 / 空 →「时」，与后端 normDurUnit + 默认值一致） */
        normDurUnit(v) {
            const s = String(v === undefined || v === null ? '' : v).trim();
            return ['时', '分', '秒', '天', '月', '年'].includes(s) ? s : '时';
        },
        /**
         * 选中已有条目 → 类型 / 单位 / 分母 / 时长单位全部锁定，使用该条目已定的口径。
         * （需求：选到已有条目时不许在表单里自定义，要改去「条目管理」改根源）
         */
        applyTracker(t) {
            if (!t) return;
            this.form.trackerId = t.id || '';
            this.form.trackerName = t.name || this.form.trackerName;
            this.form.valueType = t.valueType || 'flow';
            /* v1.3.5.9：性质不再跟随条目（它是每条登记自己的事） */
            this.form.unit = t.unit || '';
            this.form.portion = t.portion || '';
            /* v1.4.1.12：时长单位跟随条目 */
            this.form.durationUnit = this.normDurUnit(t.durationUnit);
            /*
             * v1.4.1.12（需求）：描述 = 条目上没值就能在这里补，有值才只读回填。
             */
            this.form.trackerDesc = String(t.desc || '');
            this.descLocked = !!String(t.desc || '').trim();
            /*
             * v1.4.1.4（需求）：条目已定义过条件判断 → 回填并锁定。
             * 条件已经不是「这一条登记」的事，而是条目的口径，所以不能在这里改。
             * v1.4.1.12（需求）：条目上没有条件时，这里重新可编辑（不再是「非首次创建一律锁死」）。
             */
            const conds = Array.isArray(t.conditions) ? t.conditions : [];
            this.form.conditions = conds.map((c) => ({
                op: CONDITION_OPS.includes(String(c.op)) ? String(c.op) : '>=',
                value: c.value === 0 || c.value ? String(c.value) : '',
                result: String(c.result || ''),
                resultValue: c.resultValue === 0 || c.resultValue ? String(c.resultValue) : '',
                resultUnit: String(c.resultUnit || ''),
            }));
            this.condLocked = conds.length > 0;
            /* v1.4.1.1：时长类型条目的主数值固定 0；时间口径以条目的时长单位为准 */
            if (String(this.form.valueType || '') === 'duration') {
                this.form.amount = '0';
            }
            this.locked = true;
        },
        /* ── 其它候选 ─────────────────────────────────────────── */
        suggestFrom(key, q, cb) {
            /* v1.4.1.6（需求）：位置走两段式 —— 别的字段仍是本地过滤 */
            if (key === 'places') {
                this.suggestPlaces(String(q || '').trim(), cb);
                return;
            }
            /* v1.4.1.14（需求）：标记也改成两段式（聚焦登记分类 / 输入跨类型） */
            if (key === 'markers') {
                this.suggestMarkers(String(q || '').trim(), cb);
                return;
            }
            const kw = String(q || '').trim().toLowerCase();
            const arr = (this.candidates && this.candidates[key]) || [];
            cb(arr.filter((v) => !kw || String(v).toLowerCase().includes(kw)).slice(0, 20).map((v) => ({ value: v })));
        },
        /**
         * v1.4.1.14（需求）：登记表单「标记」候选的两段式。
         *   · 光标刚进框（q 为空）→ 只给登记分类的标记（candidates.markers）；
         *   · 开始输入 → 当前实例内跨类型搜（记事 / 待办 / 瞬间 / 文章填过的也能选）。
         */
        async suggestMarkers(q, cb) {
            const local = (this.candidates && this.candidates.markers) || [];
            const kw = String(q || '').trim().toLowerCase();
            if (!kw) {
                const list = local.slice(0, 20).map((v) => ({ value: v }));
                this.markerCache[''] = list;
                cb(list);
                return;
            }
            if (this.markerCache[kw]) {
                cb(this.markerCache[kw]);
                return;
            }
            const localHit = local.filter((v) => String(v).toLowerCase().includes(kw)).slice(0, 20);
            try {
                const params = new URLSearchParams({ instanceId: this.instanceId || '', q, type: 'register' });
                const res = await fetchWithAuth(`/api/dict/markers?${params.toString()}`);
                const data = await res.json().catch(() => ({}));
                const rows = Array.isArray(data) ? data : (data.list || []);
                const seen = new Set(localHit.map((v) => v.toLowerCase()));
                const out = localHit.slice();
                for (const v of rows) {
                    const s = String(v || '').trim();
                    if (!s || seen.has(s.toLowerCase())) continue;
                    seen.add(s.toLowerCase());
                    out.push(s);
                    if (out.length >= 20) break;
                }
                const list = out.slice(0, 20).map((v) => ({ value: v }));
                this.markerCache[kw] = list;
                cb(list);
            } catch (e) {
                cb(localHit.map((v) => ({ value: v })));
            }
        },
        /**
         * v1.4.1.14（需求）：登记表单「标签」候选 —— 聚焦只给登记分类的标签，
         * 输入后到全实例跨内容类型搜。el-select 走 remote，所以这里直接换 tagOptions。
         */
        async searchTags(q) {
            const kw = String(q || '').trim();
            const local = (this.candidates && this.candidates.tags) || [];
            if (!kw) {
                this.tagOptions = local.slice();
                return;
            }
            const lower = kw.toLowerCase();
            const localHit = local.filter((v) => String(v).toLowerCase().includes(lower));
            this.tagSearching = true;
            try {
                const params = new URLSearchParams({ instanceId: this.instanceId || '', q: kw, type: 'register' });
                const res = await fetchWithAuth(`/api/dict/tags?${params.toString()}`);
                const data = await res.json().catch(() => ({}));
                const rows = Array.isArray(data) ? data : (data.list || []);
                const seen = new Set(localHit.map((v) => String(v).toLowerCase()));
                const out = localHit.slice();
                for (const v of rows) {
                    const s = String(v || '').trim();
                    if (!s || seen.has(s.toLowerCase())) continue;
                    seen.add(s.toLowerCase());
                    out.push(s);
                    if (out.length >= 40) break;
                }
                this.tagOptions = out;
            } catch (e) {
                this.tagOptions = localHit;
            } finally {
                this.tagSearching = false;
            }
        },
        /** 标签下拉收起后把候选还原成「登记分类」，下次聚焦仍是本模块优先 */
        onTagVisible(open) {
            if (open) {
                if (!this.tagSearching) this.tagOptions = (this.candidates.tags || []).slice();
                return;
            }
            this.tagOptions = (this.candidates.tags || []).slice();
        },
        /**
         * v1.4.1.6（需求）：登记表单的位置候选。
         *   · 光标刚进框（没输入）→ 只给「登记」这一类的位置（= 候选接口里的登记历史）；
         *   · 开始输入 → 在当前实例里跨类型搜（瞬间 / 记事 / 待办 / 文章填过的也能搜到）。
         * 本地命中先返回，网络结果到了再去重合并，输入过程中不会出现空列表跳变。
         */
        async suggestPlaces(q, cb) {
            const local = (this.candidates && this.candidates.places) || [];
            if (!q) {
                cb(local.slice(0, 20).map((v) => ({ value: v })));
                return;
            }
            const kw = q.toLowerCase();
            if (this.placesCache[kw]) {
                cb(this.placesCache[kw]);
                return;
            }
            const localHit = local.filter((v) => String(v).toLowerCase().includes(kw)).slice(0, 20);
            try {
                const params = new URLSearchParams({ instanceId: this.instanceId || '', q });
                const res = await fetchWithAuth(`/api/locations?${params.toString()}`);
                const data = await res.json().catch(() => ({}));
                const rows = Array.isArray(data) ? data : data.list || [];
                const seen = new Set(localHit.map((v) => v.toLowerCase()));
                const out = localHit.slice();
                for (const v of rows) {
                    const s = String(v || '').trim();
                    if (!s || seen.has(s.toLowerCase())) continue;
                    seen.add(s.toLowerCase());
                    out.push(s);
                    if (out.length >= 20) break;
                }
                const list = out.slice(0, 20).map((v) => ({ value: v }));
                this.placesCache[kw] = list;
                cb(list);
            } catch (e) {
                cb(localHit.map((v) => ({ value: v })));
            }
        },
        /* ── 附件：选择文件 / 本地上传 / 链接提取 ──────────────── */
        onPickedFiles(files) {
            for (const f of files || []) {
                const id = String(f.id || f.src || '');
                if (!id) continue;
                this.cacheAttachment({
                    fileId: id,
                    url: String(f.url || f.src || ''),
                    thumbUrl: String(f.thumbUrl || ''),
                    name: String(f.name || ''),
                    originalName: String(f.originalName || f.name || ''),
                    mime: String(f.mime || ''),
                    mediaKind: String(f.mediaKind || ''),
                });
            }
            const ids = (files || []).map((f) => String(f.id || f.src || '')).filter(Boolean);
            const set = new Set([...(this.form.attachments || []), ...ids]);
            this.form.attachments = Array.from(set).slice(0, 30);
            this.loadAttachmentViews();
        },
        /** 缓存一条附件视图；mediaKind 缺失时按 mime 猜（后端没给就是本地选的旧数据） */
        cacheAttachment(view) {
            if (!view || !view.fileId) return;
            const kind = view.mediaKind || this.kindOfMime(view.mime);
            this.attachMap[view.fileId] = {
                ...view,
                mediaKind: kind,
                thumbUrl: view.thumbUrl || (kind === 'image' ? view.url : ''),
            };
        },
        kindOfMime(mime) {
            const m = String(mime || '').toLowerCase();
            if (!m) return 'file';
            if (m.startsWith('image/')) return 'image';
            if (m.startsWith('video/')) return 'video';
            if (m.startsWith('audio/')) return 'audio';
            return 'file';
        },
        /**
         * v1.3.5.9：登记数值输入约束 —— 最多 4 位小数，并按性质限制正负。
         * 直接写回 form.amount（el-input 的 @input 拿到的就是当前字符串）。
         */
        onAmountInput(v) {
            let str = String(v === undefined || v === null ? '' : v);
            const neg = str.trim().startsWith('-');
            str = str.replace(/[^\d.]/g, '');
            /* 只留第一个小数点，小数最多 4 位 */
            const dot = str.indexOf('.');
            if (dot >= 0) {
                str = `${str.slice(0, dot)}.${str.slice(dot + 1).replace(/\./g, '').slice(0, 4)}`;
            }
            const dir = Number(this.form.direction) || 0;
            let next = str;
            if (dir === 1) next = str;
            else if (dir === -1) next = str ? `-${str}` : (neg ? '-' : '');
            else next = `${neg && str ? '-' : ''}${str}`;
            if (next !== v) this.form.amount = next;
        },
        /** 切换性质时把已输入的数值掰到对应符号 */
        syncAmountSign() {
            const raw = String(this.form.amount === undefined || this.form.amount === null ? '' : this.form.amount).trim();
            if (!raw || raw === '-' || raw === '+') return;
            const n = Number(raw.replace(/[,\s]/g, ''));
            if (!Number.isFinite(n)) return;
            const dir = Number(this.form.direction) || 0;
            if (dir === 1 && n < 0) this.form.amount = String(Math.abs(n));
            else if (dir === -1 && n > 0) this.form.amount = `-${Math.abs(n)}`;
        },
        /** v1.3.5.9：每次打开都回到顶部（标题位置），别停在上次滚到的地方 */
        scrollToTop() {
            this.$nextTick(() => {
                const body = this.$el && this.$el.querySelector ? this.$el.querySelector('.rep-body') : null;
                if (body) body.scrollTop = 0;
                const f = this.$refs.regForm;
                if (f && typeof f.scrollTop === 'number') f.scrollTop = 0;
            });
        },
        /**
         * v1.4.1.3：页面版不再有「弹层打开」这一步，但 el-input 的 autosize 仍要
         * 在首帧渲染完成后重量一次 —— 进页面时如果先 v-loading 遮着、再渲染表单，
         * 隐藏状态下量出来的高度会是 0（与 v1.4.1.2 弹层那个坑同源）。
         */
        resizeTextareas() {
            this.$nextTick(() => {
                ['detailInput', 'descInput'].forEach((key) => {
                    const comp = this.$refs[key];
                    if (comp && typeof comp.resizeTextarea === 'function') comp.resizeTextarea();
                });
            });
        },
        removeAttachment(i) {
            const list = this.form.attachments.slice();
            list.splice(i, 1);
            this.form.attachments = list;
            this.loadAttachmentViews();
        },
        prepareTarget() {
            this.uploadPrefill = {
                channelId: '',
                instanceId: this.instanceId || '',
                uploadFolder: defaultUploadFolder('register'),
                uploadSource: 'Attachment',
            };
        },
        pickLocalFile() {
            this.$refs.fileInput && this.$refs.fileInput.click();
        },
        onLocalFilesChosen(e) {
            const files = Array.from((e.target && e.target.files) || []);
            e.target.value = '';
            if (!files.length) return;
            this.pendingLink = '';
            this.pendingFiles = files;
            this.uploadHint = this.$t('reg.uploadHint', { n: files.length });
            this.prepareTarget();
            this.targetVisible = true;
        },
        extractLink() {
            this.$prompt(this.$t('notes.linkTip'), this.$t('notes.linkExtract'), {
                confirmButtonText: this.$t('notes.linkTransfer'),
                cancelButtonText: this.$t('common.cancel'),
                inputPlaceholder: 'https://example.com/a.jpg',
                inputType: 'textarea',
                inputAttributes: { rows: 4 },
                inputValidator: (v) => {
                    const s = String(v || '').trim();
                    if (!s) return this.$t('notes.linkEmpty');
                    if (!/^https?:\/\//i.test(s)) return this.$t('notes.linkInvalid');
                    return true;
                },
            })
                .then(({ value }) => {
                    this.pendingFiles = [];
                    this.pendingLink = String(value || '').trim();
                    this.uploadHint = '';
                    this.prepareTarget();
                    this.targetVisible = true;
                })
                .catch(() => {});
        },
        async onTargetConfirm(target) {
            this.targetVisible = false;
            if (this.pendingLink) return this.transferLink(target);
            return this.uploadLocalFiles(target);
        },
        async transferLink(target) {
            const url = this.pendingLink;
            this.pendingLink = '';
            if (!url) return;
            this.uploading = true;
            try {
                const hit = await importUrlToBed(url, target, { source: 'Attachment' });
                this.addAttachmentFromBed(hit);
                this.$message.success(this.$t('notes.linkOk'));
            } catch (e) {
                this.$message.error(this.$t('notes.linkFail', { msg: e.message || '' }));
            } finally {
                this.uploading = false;
            }
        },
        /** 串行上传：避免同时打满带宽，也让失败数可读 */
        async uploadLocalFiles(target) {
            const files = this.pendingFiles.slice();
            this.pendingFiles = [];
            if (!files.length) return;
            this.uploading = true;
            let ok = 0;
            let fail = 0;
            for (const f of files) {
                try {
                    const hit = await uploadOne(f, target, { source: 'Attachment' });
                    this.addAttachmentFromBed({ ...hit, originalName: hit.originalName || f.name || '' });
                    ok += 1;
                } catch (err) {
                    fail += 1;
                }
            }
            this.uploading = false;
            if (fail) this.$message.error(this.$t('notes.uploadPartial', { ok, fail }));
            else if (ok) this.$message.success(this.$t('notes.uploadOk', { n: ok }));
        },
        addAttachmentFromBed(hit) {
            const id = String((hit && (hit.fileId || hit.id)) || '');
            if (!id) return;
            const src = String((hit && (hit.src || hit.url)) || '');
            this.cacheAttachment({
                fileId: id,
                url: src,
                thumbUrl: String((hit && hit.thumbUrl) || ''),
                name: String((hit && hit.name) || ''),
                originalName: String((hit && hit.originalName) || (hit && hit.name) || ''),
                mime: String((hit && (hit.mime || hit.type)) || ''),
                mediaKind: String((hit && hit.mediaKind) || ''),
            });
            const set = new Set([...(this.form.attachments || []), id]);
            this.form.attachments = Array.from(set).slice(0, 30);
            this.loadAttachmentViews();
        },
        /* ── 文档 ─────────────────────────────────────────────── */
        async openDocPicker() {
            this.docPickerVisible = true;
            if (this.docList.length) return;
            this.docLoading = true;
            try {
                const qs = new URLSearchParams({ kind: 'memo', instanceId: this.instanceId || '', page: '1', pageSize: '100' });
                const res = await fetchWithAuth(`/api/notes/list?${qs.toString()}`);
                const data = await res.json().catch(() => ({}));
                const rows = Array.isArray(data) ? data : data.list || [];
                this.docList = rows.map((r) => ({ id: r.id, title: r.title || '' }));
            } catch (e) {
                this.docList = [];
            } finally {
                this.docLoading = false;
            }
        },
        pickDoc(d) {
            this.form.docNoteId = d.id;
            this.docTitle = d.title || d.id;
            this.docPickerVisible = false;
        },
        clearDoc() {
            this.form.docNoteId = '';
            this.docTitle = '';
        },
        /* ── 标签：空格 = 回车 ─────────────────────────────────── */
        onTagKeydown(e) {
            if (!e || (e.key !== ' ' && e.key !== 'Spacebar' && e.keyCode !== 32)) return;
            // 中文输入法组字时空格是选字键，绝不能抢
            if (e.isComposing) return;
            const el = e.target;
            if (!el || el.tagName !== 'INPUT') return;
            if (!String(el.value || '').trim()) return;
            e.preventDefault();
            e.stopPropagation();
            el.dispatchEvent(
                new KeyboardEvent('keydown', {
                    key: 'Enter',
                    code: 'Enter',
                    keyCode: 13,
                    which: 13,
                    bubbles: true,
                    cancelable: true,
                }),
            );
        },
        /* ── 提交 ─────────────────────────────────────────────── */
        /** 点「保存」→ 先让浏览器真的提交一次表单（记忆历史值），再由 submit() 校验入库 */
        requestSubmit() {
            const f = this.$refs.regForm;
            if (f && typeof f.requestSubmit === 'function') f.requestSubmit();
            else this.submit();
        },
        async submit() {
            /* v1.3.5.9：条目 / 发生时间 / 登记数值三项必填（数值可以填 0，但不能空着） */
            const trackerName = trimText(this.form.trackerName);
            if (!trackerName) {
                this.$message.warning(this.$t('reg.itemRequired'));
                return;
            }
            if (!this.form.occurredAt) {
                this.$message.warning(this.$t('reg.timeRequired'));
                return;
            }
            /* v1.4.1.1（需求）：类型=时长时截止时间必填，且必须晚于起始 / 发生时间 */
            const dueMs = this.form.dueAt ? new Date(this.form.dueAt).getTime() : 0;
            if (this.isDuration && !dueMs) {
                this.$message.warning(this.$t('reg.dueRequired'));
                return;
            }
            if (dueMs) {
                const startMs = this.form.startAt ? new Date(this.form.startAt).getTime() : 0;
                const occurredMs = this.form.occurredAt ? new Date(this.form.occurredAt).getTime() : 0;
                if (startMs && startMs > dueMs) {
                    this.$message.warning(this.$t('reg.dueAfterStart'));
                    return;
                }
                if (occurredMs && occurredMs > dueMs) {
                    this.$message.warning(this.$t('reg.dueAfterOccurred'));
                    return;
                }
            }
            const amountRaw = trimText(this.form.amount);
            if (amountRaw === '' || amountRaw === '-' || amountRaw === '+') {
                this.$message.warning(this.$t('reg.amountRequired'));
                return;
            }
            const amountNum = Number(amountRaw.replace(/[,\s]/g, ''));
            if (!Number.isFinite(amountNum)) {
                this.$message.warning(this.$t('reg.amountInvalid'));
                return;
            }
            /* v1.3.5.9：支持 4 位小数（多余的截掉，不让浮点尾巴进库） */
            const amount = Math.round(amountNum * 10000) / 10000;
            const qtyRaw = trimText(this.form.quantity);
            const quantity = qtyRaw === '' ? 1 : Number(qtyRaw.replace(/[,\s]/g, ''));
            if (!Number.isFinite(quantity) || quantity === 0) {
                this.$message.warning(this.$t('reg.quantityInvalid'));
                return;
            }
            this.saving = true;
            try {
                const body = {
                    trackerId: this.form.trackerId || '',
                    trackerName,
                    /* v1.4.1.2：描述只在「新建条目」这条路径上生效，已有条目由后端保持原值 */
                    trackerDesc: trimText(this.form.trackerDesc),
                    valueType: this.form.valueType,
                    direction: Number(this.form.direction) || 0,
                    unit: trimText(this.form.unit),
                    portion: trimText(this.form.portion),
                    /* v1.4.1.12：时长单位统一落 reg_trackers（跟随条目锁定） */
                    durationUnit: this.form.durationUnit || '时',
                    instanceId: this.instanceId || '',
                    title: trimText(this.form.title),
                    event: trimText(this.form.event),
                    occurredAt: this.form.occurredAt ? new Date(this.form.occurredAt).getTime() : Date.now(),
                    startAt: this.form.startAt ? new Date(this.form.startAt).getTime() : null,
                    dueAt: this.form.dueAt ? new Date(this.form.dueAt).getTime() : null,
                    subjectName: trimText(this.form.subjectName),
                    relatedName: trimText(this.form.relatedName),
                    placeName: trimText(this.form.placeName),
                    amount,
                    quantity,
                    currency: this.form.currency === 'NONE' ? '' : (this.form.currency || ''),
                    tags: (this.form.tags || []).map((t) => trimText(t)).filter(Boolean),
                    /* v1.4.1.4（需求）：标记 —— 后端写 markers 表 + reg_entry_markers 关联 */
                    marker: trimText(this.form.marker),
                    attachments: this.form.attachments,
                    docNoteId: this.form.docNoteId,
                    /* v1.4.1.3：子清单组 / 条件判断（空数组 = 清空；编辑态也全量覆盖） */
                    subGroups: (this.form.subGroups || []).map((g) => ({
                        name: trimText(g.name),
                        direction: Number(g.direction) || 0,
                        amount: numOf(g.amount),
                        quantity: numOf(g.quantity) === 0 ? 1 : numOf(g.quantity),
                    })),
                    conditions: (this.form.conditions || [])
                        .map((c) => ({
                            op: CONDITION_OPS.includes(String(c.op)) ? String(c.op) : '>=',
                            value: Math.round(numOf(c.value) * 10000) / 10000,
                            result: trimText(c.result),
                            /* v1.4.1.12：结果值可为空（空 = 列表里只显示结果名）；有值保留 4 位小数 */
                            resultValue: String(c.resultValue === undefined || c.resultValue === null ? '' : c.resultValue).trim() === ''
                                ? null
                                : Math.round(numOf(c.resultValue) * 10000) / 10000,
                            resultUnit: trimText(c.resultUnit),
                        }))
                        .filter((c) => !!c.result),
                };
                const url = this.isEdit ? `/api/reg/entries/${encodeURIComponent(this.form.id)}` : '/api/reg/entries';
                const res = await fetchWithAuth(url, {
                    method: this.isEdit ? 'PUT' : 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(body),
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok || data.success === false) throw new Error(data.message || this.$t('common.failed'));
                this.$message.success(this.isEdit ? this.$t('reg.saveOk') : this.$t('reg.addOk'));
                /* v1.4.1.3：保存后回到来处（列表页重新挂载时会自己重拉数据） */
                this.goBack();
            } catch (e) {
                this.$message.error(e.message || this.$t('common.failed'));
            } finally {
                this.saving = false;
            }
        },
        fmtTime(ms) {
            const d = new Date(Number(ms) || 0);
            if (!ms || !Number.isFinite(d.getTime())) return '—';
            const pad = (n) => String(n).padStart(2, '0');
            return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
        },
    },
};
</script>

<style scoped>
/*
 * v1.4.1.3：页面骨架（与文章编辑页一致）
 * 顶栏固定、正文自己滚 —— 表单变长以后（子清单组 / 条件判断）不能再让整页跟着滚。
 */
.rep-page {
    display: flex;
    flex-direction: column;
    height: 100vh;
    height: 100dvh;
    background: var(--el-bg-color-page);
    /* 全站后台有若干处 text-align: center 的继承，这里显式归左 */
    text-align: left;
    overflow: hidden;
}
.rep-topbar {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 14px;
    background: var(--el-bg-color);
    border-bottom: 1px solid var(--el-border-color-lighter);
}
.rep-topbar-title {
    font-size: 14px;
    font-weight: 600;
    color: var(--el-text-color-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.rep-topbar-right {
    margin-left: auto;
    display: flex;
    gap: 8px;
}
.rep-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 14px;
}
.rep-inner {
    max-width: 1080px;
    margin: 0 auto;
    padding-bottom: 20px;
}
@media (max-width: 600px) {
    .rep-body {
        padding: 8px 6px 16px;
    }
    .rep-topbar {
        padding: 6px 8px;
        gap: 6px;
    }
    .rep-topbar-title {
        display: none;
    }
}

.reg-body {
    /* v1.4.1.3：页面里由 .rep-body 负责滚动，表单本身不再限高 */
    text-align: left;
}

/*
 * v1.3.5.7：按参考图改成「表格化」布局 —— 6 列栅格，整行 span 6、
 * 两列 span 3、三列 span 2。单元格自己画右边框 / 下边框，容器画上 + 左，
 * 拼出来就是整张表格，且不会出现 2px 的重叠线。
 */
.reg-grid {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    border-top: 1px solid var(--el-border-color);
    border-left: 1px solid var(--el-border-color);
    border-radius: 8px;
    overflow: hidden;
}

.reg-cell {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    padding: 6px 10px 8px;
    border-right: 1px solid var(--el-border-color);
    border-bottom: 1px solid var(--el-border-color);
    transition: background 0.15s ease;
}

.reg-cell:focus-within {
    background: var(--el-fill-color-lighter);
}

.reg-span-6 { grid-column: span 6; }
.reg-span-3 { grid-column: span 3; }
.reg-span-2 { grid-column: span 2; }

/*
 * v1.4.1.14（需求）：发生对象 / 关联对象之间的分隔线，
 * 颜色与「发生时间」输入框右边框（.reg-time-cell + .reg-time-cell 的左边线）一致。
 */
.reg-cell.reg-people-sep {
    border-right-color: var(--el-border-color-lighter);
}

/*
 * v1.4.1.12（需求）：发生时间 / 起始时间 / 截止时间 / 时长单位四项同一行。
 * 六列栅格放不下四等分，所以在整行单元格里再开一个四列内网格；
 * 单元格自身的内边距交给内网格，边框用左边线补齐，视觉上仍是同一张表。
 */
.reg-time-block {
    padding: 0;
}
.reg-time-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    min-width: 0;
}
.reg-time-cell {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    padding: 6px 10px 8px;
}
/*
 * v1.4.1.14（修复移动端清空按钮点不到）：
 * el-date-picker 的根节点自带固定宽度（Element Plus 的 --el-date-editor-width: 220px），
 * .reg-plain 的 width:100% 因为作用域 id 不落透传组件而失效。
 * 四列布局下桌面端每格刚好够宽，移动端每格只有 ~188px —— 输入框实际还是 220px，
 * 直接压到右边格子上，尾部的清空按钮落在隔壁单元格底下，点不到。
 * 这里用 :deep 把宽度真正压回 100%，输入框与清空按钮都回到本格之内。
 */
.reg-time-cell :deep(.el-date-editor.el-input) {
    width: 100%;
    min-width: 0;
}
.reg-time-cell + .reg-time-cell {
    border-left: 1px solid var(--el-border-color-lighter);
}

.reg-cell-label {
    font-size: 12px;
    line-height: 16px;
    color: var(--el-text-color-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.reg-cell-label em {
    color: var(--el-color-danger);
    font-style: normal;
}

.reg-cell-hint {
    margin-top: 2px;
    font-size: 11px;
    color: var(--el-text-color-placeholder);
    font-variant-numeric: tabular-nums;
}

/* v1.4.1.12：类型选择框下方的一句说明（长句允许换行，不省略） */
.reg-type-hint {
    white-space: normal;
    line-height: 15px;
    overflow: visible;
    text-overflow: clip;
}

.reg-full {
    width: 100%;
}

/* 表格里的输入框去掉自己的边框，只留单元格的表格线（与参考图一致） */
.reg-plain {
    width: 100%;
}

/*
 * 注意：这里必须挂在 .reg-cell 上，不能挂在 .reg-plain 上 ——
 * el-autocomplete / el-date-picker 是「透传 attrs」的组件，class 落到了根节点，
 * 但作用域 id（data-v-xxx）没有跟着落下去，`.reg-plain[data-v]` 选择器会全部失配，
 * 结果自动完成框和时间框还留着自带的边框与白底。挂在原生 div 的 .reg-cell 上才稳定。
 */
.reg-cell :deep(.el-input__wrapper),
.reg-cell :deep(.el-select__wrapper) {
    padding: 0 2px;
    background: transparent;
    box-shadow: none !important;
}

.reg-cell :deep(.el-input__inner),
.reg-cell :deep(.el-select__placeholder),
.reg-cell :deep(.el-select__selected-item) {
    font-size: 13px;
    color: var(--el-text-color-primary);
}

/* 文本域：内容超出后自动增高（v1.4.1.2：最高不超过视口 35%，超出部分内部滚动） */
.reg-cell :deep(.el-textarea__inner) {
    padding: 0 2px;
    background: transparent;
    box-shadow: none !important;
    resize: none;
    font-size: 13px;
    line-height: 1.6;
    /*
     * Element Plus 的 autosize 会内联写 overflow-y:hidden（它自己按行数封顶），
     * 一旦内容超过 max-height 就会被直接裁掉、滚不动 —— 这里必须 !important 抢回来。
     */
    overflow-y: auto !important;
}
.reg-cell :deep(.reg-detail .el-textarea__inner) {
    /* v1.4.1.2（需求）：详情最高占视口 35%，超过后框内滚动 */
    max-height: 35vh;
}
/* v1.4.1.2：条目描述（默认 3 行、最多 5 行由 autosize 的 maxRows 控制） */
.reg-cell :deep(.reg-desc .el-textarea__inner) {
    max-height: none;
    color: var(--el-text-color-primary);
}
.reg-cell :deep(.reg-desc.is-locked .el-textarea__inner) {
    color: var(--el-text-color-regular);
    cursor: default;
}

/* v1.3.5.8：附件按钮在表格外，默认换行排列 */
.reg-file-btns {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin-top: 10px;
}

.reg-file-input {
    display: none;
}

.reg-btn-icon {
    margin-right: 5px;
}

.reg-attach-icon {
    color: var(--el-color-primary);
}

.reg-attach-count,
.reg-doc-name {
    font-size: 12px;
    color: var(--el-text-color-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* v1.3.5.9：附件缩略图（复刻瞬间编辑页：88px 正方形、圆角 8、铺满裁切） */
.reg-assets {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 10px;
}

.reg-asset {
    position: relative;
    width: 88px;
    height: 88px;
    border-radius: 8px;
    overflow: hidden;
    background: var(--note-cell-bg, rgba(127, 127, 127, 0.12));
}

.reg-asset-img {
    width: 100%;
    height: 100%;
    display: block;
}

.reg-asset-img :deep(img) {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
}

.reg-asset-video {
    object-fit: contain;
    background: #000;
}

.reg-asset-play {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    font-size: 15px;
    text-shadow: 0 1px 4px rgba(0, 0, 0, 0.55);
    pointer-events: none;
}

.reg-asset-cover {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    width: 100%;
    height: 100%;
    padding: 6px;
    box-sizing: border-box;
    color: var(--el-text-color-secondary);
    font-size: 16px;
}

.reg-asset-name {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
    text-align: center;
    word-break: break-all;
    font-size: 10.5px;
    line-height: 1.35;
}

.reg-asset-del {
    position: absolute;
    top: 2px;
    right: 2px;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: rgba(0, 0, 0, 0.55);
    color: #fff;
    font-size: 9px;
    line-height: 1;
    cursor: pointer;
}

.reg-attach-list {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 8px;
}

.reg-attach-item {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 100%;
    padding: 3px 8px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 6px;
    font-size: 12px;
    color: var(--el-text-color-regular);
}

.reg-attach-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.reg-attach-del,
.reg-doc-clear {
    border: 0;
    background: transparent;
    color: var(--el-text-color-secondary);
    cursor: pointer;
    font-size: 14px;
    line-height: 1;
}

.reg-footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    /* v1.4.1.3：页面版底部按钮与表单之间留出距离（原来靠弹层 footer 分隔） */
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px solid var(--el-border-color-lighter);
}

/* ── v1.4.1.3：子清单组 / 条件判断 ───────────────────────── */
.reg-sub-block,
.reg-cond-block {
    gap: 4px;
}
.reg-sub-head {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
}
.reg-sub-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--el-text-color-primary);
}
.reg-sub-total,
.reg-cond-preview {
    font-size: 12px;
    color: var(--el-text-color-secondary);
    font-variant-numeric: tabular-nums;
}
.reg-cond-preview em {
    margin-left: 6px;
    padding: 1px 8px;
    border-radius: 999px;
    background: var(--el-color-primary-light-9);
    color: var(--el-color-primary);
    font-style: normal;
    font-weight: 600;
}
.reg-cond-preview em.is-none {
    background: var(--el-fill-color-light);
    color: var(--el-text-color-placeholder);
    font-weight: 400;
}
.reg-sub-add {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 24px;
    padding: 0 10px;
    border: 1px solid var(--el-border-color);
    border-radius: 999px;
    background: transparent;
    color: var(--el-text-color-regular);
    font-family: inherit;
    font-size: 12px;
    cursor: pointer;
}
.reg-sub-add:hover {
    border-color: var(--el-color-primary);
    color: var(--el-color-primary);
}
/* v1.4.1.12（需求）：「添加子项 / 添加判断」独立一行、水平居中 */
.reg-sub-addline {
    display: flex;
    justify-content: center;
    padding: 8px 0 2px;
}
.reg-sub-addline .reg-sub-add {
    margin-left: 0;
}
.reg-sub-hint {
    margin: 0;
    font-size: 11px;
    line-height: 16px;
    color: var(--el-text-color-placeholder);
}
.reg-sub-empty {
    padding: 6px 2px;
    font-size: 12px;
    color: var(--el-text-color-placeholder);
}
.reg-sub-table {
    display: flex;
    flex-direction: column;
    border-top: 1px solid var(--el-border-color-lighter);
}
.reg-sub-row {
    display: grid;
    /*
     * v1.4.1.11（需求）：份量列缩短一点（1fr → 0.75fr）—— 这一列一般只填 1 / 0.5 这类数字，
     * 原来和「数值」几乎同宽太浪费；省下的宽度留给「名称」。
     * v1.4.1.14（需求）：列间距改为 0，间隔交给 .reg-sub-cell 的内边距，
     * 这样竖分隔线才能贴着单元格画满整行高度。
     */
    grid-template-columns: minmax(0, 2fr) minmax(0, 1.2fr) minmax(0, 1.2fr) minmax(0, 0.75fr) 30px;
    align-items: center;
    gap: 0;
    padding: 5px 0;
    border-bottom: 1px solid var(--el-border-color-lighter);
}
/*
 * v1.4.1.14（需求）：子项数值 / 条件判断两张表的列分隔线。
 * 颜色统一取 --el-border-color-lighter（与「发生时间」输入框右边框同一条线），
 * 比表格外框的 --el-border-color 淡一档，读起来是同一张表但不抢正文。
 */
.reg-sub-cell {
    display: flex;
    align-items: center;
    min-width: 0;
    padding: 0 6px;
}
.reg-sub-cell > * {
    width: 100%;
    min-width: 0;
}
.reg-sub-cell.is-sep {
    border-left: 1px solid var(--el-border-color-lighter);
}
.reg-cond-table .reg-sub-row {
    /*
     * v1.4.1.12（需求）：条件行加「结果名 / 结果值 / 单位」三列。
     * 顺序：条件 · 判断值 · 结果名 · 结果值 · 单位 · 删除。
     */
    grid-template-columns: minmax(0, 0.75fr) minmax(0, 0.9fr) minmax(0, 1.5fr) minmax(0, 0.9fr) minmax(0, 0.7fr) 30px;
}
.reg-sub-row--head {
    padding: 4px 0;
    font-size: 11px;
    color: var(--el-text-color-placeholder);
    background: var(--el-fill-color-lighter);
    border-bottom: 1px solid var(--el-border-color-lighter);
}
.reg-sub-row--head span {
    /* v1.4.1.14：与 .reg-sub-cell 的内边距对齐（列间距改成 0 之后必须同步） */
    padding: 0 6px;
}
.reg-sub-del {
    width: 26px;
    height: 26px;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: var(--el-text-color-placeholder);
    cursor: pointer;
    font-size: 12px;
}
.reg-sub-del:hover {
    background: var(--el-color-danger-light-9);
    color: var(--el-color-danger);
}
/* v1.4.1.4：条件区块锁定态的占位（保持网格列宽不塌） */
.reg-sub-del.is-placeholder {
    display: inline-block;
    cursor: default;
}
.reg-sub-del.is-placeholder:hover {
    background: transparent;
}
/* v1.4.1.4：「条件判断已锁定」的胶囊提示 */
.reg-cond-lock {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 24px;
    padding: 0 10px;
    border-radius: 999px;
    background: var(--el-fill-color-light);
    color: var(--el-text-color-secondary);
    font-size: 12px;
}
.reg-cond-table.is-locked .reg-sub-row :deep(.el-input__wrapper),
.reg-cond-table.is-locked .reg-sub-row :deep(.el-select__wrapper) {
    background: var(--el-fill-color-lighter);
}
/* v1.4.1.4：标记输入框前缀图标（与发布瞬间的标记一致） */
.reg-marker-icon {
    color: var(--el-text-color-placeholder);
    font-size: 12px;
}
/* 子表格里的输入框保留细边框：这是行内表格，去掉边框就分不清哪一格是哪一格 */
.reg-sub-row :deep(.el-input__wrapper),
.reg-sub-row :deep(.el-select__wrapper) {
    box-shadow: 0 0 0 1px var(--el-border-color-lighter) inset;
}
@media (max-width: 600px) {
    /*
     * v1.4.1.8（需求）：移动端「份量」栏调窄一点 —— 它一般只填一个数（1 / 0.5），
     * 原来和「数值」同宽太浪费；省出来的宽度给「名称」（最容易写长的一栏）。
     * 总 fr 数保持不变（4.4），所以四栏仍是同一套比例，不会互相挤动。
     * v1.4.1.11（需求）：再收窄一档（0.65 → 0.55），口径与桌面端同步。
     */
    .reg-sub-row {
        grid-template-columns: minmax(0, 1.8fr) minmax(0, 1fr) minmax(0, 1fr) minmax(0, 0.55fr) 26px;
        gap: 0;
    }
    /* v1.4.1.14：窄屏收一档内边距，给输入框留出更多可视宽度 */
    .reg-sub-cell {
        padding: 0 4px;
    }
    .reg-sub-row--head span {
        padding: 0 4px;
    }
    .reg-cond-table .reg-sub-row {
        /*
         * v1.4.1.12（需求）：移动端「条件」列缩短到刚好放下选项值（>= / != 这类两字符），
         * 「单位」列也短一点，把宽度让给结果名。
         * v1.4.1.14（需求）：单位列再收窄（44 → 36），省出的宽度全部给「结果名」。
         */
        grid-template-columns: 52px minmax(0, 0.9fr) minmax(0, 1.55fr) minmax(0, 0.8fr) 36px 26px;
        gap: 0;
    }
}

/* v1.3.5.8：附件数量靠左，按钮仍在右侧 */
.reg-footer .reg-attach-count {
    margin-right: auto;
}

.reg-doc-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 46vh;
    overflow-y: auto;
    margin-top: 10px;
}

.reg-doc-item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--el-text-color-regular);
    font: inherit;
    font-size: 13px;
    text-align: left;
    cursor: pointer;
}

.reg-doc-item:hover {
    background: var(--el-fill-color-light);
}

.reg-doc-icon {
    color: var(--el-color-primary);
}

.reg-doc-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.reg-doc-empty {
    padding: 24px 0;
    text-align: center;
    font-size: 12.5px;
    color: var(--el-text-color-secondary);
}

/* 窄屏：保留两列（3+3 = 一行两项），只有整行项继续占满 */
@media (max-width: 560px) {
    /*
     * v1.4.1.12（需求）：移动端按「两项一行」排 ——
     *   类型 + 性质 / 主数值 + 份量 / 单位 + 分母 / 发生对象 + 关联对象。
     * 原来这里把所有 span-3、span-2 都改成整行，才变成一项一行。
     */
    .reg-span-3,
    .reg-span-2 {
        grid-column: span 3;
    }

    /* 时间组：发生时间 + 起始时间 / 截止时间 + 时长单位 */
    .reg-time-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .reg-time-cell {
        padding: 6px 8px 8px;
    }
    /*
     * v1.4.1.14（需求）：移动端时间输入框去掉前面的日历图标，
     * 输入起点前移到图标的位置 —— 窄屏下图标 + 文字 + 清空按钮挤在一起，
     * 清空按钮会被挤出可视区点不到。桌面端保留图标。
     */
    .reg-time-cell :deep(.el-input__prefix) {
        display: none;
    }
    .reg-time-cell :deep(.el-input__wrapper) {
        padding-left: 0;
    }
    .reg-time-cell :deep(.el-input__inner) {
        padding-left: 0;
    }
    .reg-time-cell:nth-child(3) {
        border-left: 0;
        border-top: 1px solid var(--el-border-color-lighter);
    }
    .reg-time-cell:nth-child(4) {
        border-top: 1px solid var(--el-border-color-lighter);
    }

    /*
     * v1.4.1.3：原来这里有一条 `.reg-body { max-height: 72vh }`（弹窗时代让表单
     * 在弹层里自己滚）。改成整页后滚动容器是 .rep-body，这条规则会把表单截断成
     * 一屏高、把子清单组 / 条件判断挤到父容器外面 —— 按钮行因此浮在表单中间。
     */

    /*
     * v1.3.5.8：附件按钮在移动端必须保持一行（选择文件 / 本地上传 / 链接数据 / 挂载文档），
     * 不换行、可左右滑动；左右边距收小以多挤出一截可视宽度。
     */
    .reg-file-btns {
        flex-wrap: nowrap;
        overflow-x: auto;
        overflow-y: hidden;
        gap: 6px;
        margin-inline: -2px;
        padding: 0 2px 2px;
        -webkit-overflow-scrolling: touch;
        scrollbar-width: none;
    }

    .reg-file-btns::-webkit-scrollbar {
        display: none;
    }

    .reg-file-btns :deep(.el-button) {
        flex: 0 0 auto;
        margin-left: 0;
        padding: 7px 10px;
    }

    /* 移动端缩略图略小，一行能放下 4 个 */
    .reg-asset {
        width: 72px;
        height: 72px;
    }
}
</style>

<style>
/* v1.3.5.3：移动端三个时间选择器都居中显示（与文件详情的截止时间同口径） */
.reg-date-popper--center.el-popper {
    position: fixed !important;
    left: 50% !important;
    top: 50% !important;
    right: auto !important;
    bottom: auto !important;
    transform: translate(-50%, -50%) !important;
    margin: 0 !important;
    max-width: 94vw;
}
</style>
