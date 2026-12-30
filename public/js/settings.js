// Settings Panel - 系统设置页面逻辑（仅管理员可见）
(function () {
    'use strict';

    const DEFAULT_MARKER_COLORS = {
        green: { outer: '#4CAF50', inner: '#7BC67E' },
        yellow: { outer: '#F0C830', inner: '#F5DC60' },
        blue: { outer: '#3B82F6', inner: '#93C5FD' },
        orange: { outer: '#F07830', inner: '#F5A060' },
        magenta: { outer: '#F40BDC', inner: '#FA8FEF' },
        gray: { outer: '#8E98A3', inner: '#B6BEC6' }
    };

    const MARKER_LABELS = {
        green: '已完工 / 验收通过',
        yellow: '待割接 / 待派单 / 待验收',
        blue: '待施工 / 临时处理',
        orange: '维护派单 / 验收需整改',
        magenta: '建设派单',
        gray: '无法完工'
    };

    const MARKER_ORDER = ['green', 'yellow', 'blue', 'orange', 'magenta', 'gray'];

    const RULE_FIELD_LABELS = {
        color: '进度状态',
        urgency: '派单状态',
        acceptance_status: '验收状态'
    };

    const RULE_FIELD_OPTIONS = {
        color: [
            { value: 'green', label: '已完工' },
            { value: 'yellow', label: '待割接' },
            { value: 'blue', label: '待施工' },
            { value: 'temporary', label: '临时处理' },
            { value: 'red', label: '无法完工' }
        ],
        urgency: [
            { value: 'urgent', label: '建设派单' },
            { value: 'important', label: '维护派单' },
            { value: 'minor', label: '待派单' }
        ],
        acceptance_status: [
            { value: 'pending_acceptance', label: '待验收' },
            { value: 'rectification_required', label: '验收需整改' },
            { value: 'accepted', label: '验收通过' }
        ]
    };

    const STICK_COLOR = '#3D6B78';

    // 地图显示默认配置（与后端 lib/system-settings.js 保持一致）
    const DEFAULT_MAP_DISPLAY = {
        zoom_indicator_visible: true,
        label_hide_zoom_threshold: 11,
        viewport_culling_threshold: 150,
        always_show_labels: false,
        default_zoom: 12
    };
    const MAP_DISPLAY_LIMITS = {
        label_hide_zoom_threshold: { min: 3, max: 20 },
        viewport_culling_threshold: { min: 0, max: 5000 },
        default_zoom: { min: 3, max: 20 }
    };

    function clampInt(value, fallback, limit) {
        const num = Number(value);
        if (!Number.isFinite(num)) return fallback;
        let intVal = Math.floor(num);
        if (limit && Number.isFinite(limit.min) && intVal < limit.min) intVal = limit.min;
        if (limit && Number.isFinite(limit.max) && intVal > limit.max) intVal = limit.max;
        return intVal;
    }

    function escapeHtml(value) {
        const str = String(value == null ? '' : value);
        return str
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function isValidHex(value) {
        return /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/.test(String(value || ''));
    }

    function normalizeHex(value, fallback) {
        return isValidHex(value) ? String(value).toUpperCase() : fallback;
    }

    function buildMarkerSvg(outer, inner) {
        return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 240" width="60" height="72">
  <rect x="93" y="118" width="14" height="100" rx="7" fill="${STICK_COLOR}"/>
  <circle cx="100" cy="80" r="49" fill="${outer}"/>
  <circle cx="83" cy="62" r="14" fill="${inner}" opacity="0.55"/>
</svg>`;
    }


    const SettingsPanel = {
        state: {
            loaded: false,
            settings: null,
            editingColors: {},
            editingRules: [],
            editingMapDisplay: {},
            editingBatches: [],
            pendingBatchDelete: null
        },

        init() {
            const amapForm = document.getElementById('amapSettingsForm');
            if (amapForm) {
                amapForm.addEventListener('submit', (event) => {
                    event.preventDefault();
                    this.handleAmapSubmit();
                });
            }

            const saveColorsBtn = document.getElementById('saveMarkerColorsBtn');
            if (saveColorsBtn) {
                saveColorsBtn.addEventListener('click', () => this.handleMarkerColorsSave());
            }
            const resetColorsBtn = document.getElementById('resetMarkerColorsBtn');
            if (resetColorsBtn) {
                resetColorsBtn.addEventListener('click', () => this.handleMarkerColorsReset());
            }
            const saveRulesBtn = document.getElementById('saveMarkerRulesBtn');
            if (saveRulesBtn) {
                saveRulesBtn.addEventListener('click', () => this.handleMarkerRulesSave());
            }
            const saveMapDisplayBtn = document.getElementById('saveMapDisplayBtn');
            if (saveMapDisplayBtn) {
                saveMapDisplayBtn.addEventListener('click', () => this.handleMapDisplaySave());
            }
            const resetMapDisplayBtn = document.getElementById('resetMapDisplayBtn');
            if (resetMapDisplayBtn) {
                resetMapDisplayBtn.addEventListener('click', () => this.handleMapDisplayReset());
            }
            const addBatchBtn = document.getElementById('addBatchBtn');
            if (addBatchBtn) {
                addBatchBtn.addEventListener('click', () => this.handleBatchAdd());
            }
            const saveBatchesBtn = document.getElementById('saveBatchesBtn');
            if (saveBatchesBtn) {
                saveBatchesBtn.addEventListener('click', () => this.handleBatchesSave());
            }
            this.bindBatchesListEvents();

            const batchMigrateYesBtn = document.getElementById('batchMigrateYesBtn');
            if (batchMigrateYesBtn) {
                batchMigrateYesBtn.addEventListener('click', () => this.openBatchMigrateTarget());
            }
            const batchMigrateNoBtn = document.getElementById('batchMigrateNoBtn');
            if (batchMigrateNoBtn) {
                batchMigrateNoBtn.addEventListener('click', () => this.cancelBatchMigration());
            }
            const batchMigrateTargetConfirmBtn = document.getElementById('batchMigrateTargetConfirmBtn');
            if (batchMigrateTargetConfirmBtn) {
                batchMigrateTargetConfirmBtn.addEventListener('click', () => this.confirmBatchMigrate());
            }
            const batchMigrateTargetCancelBtn = document.getElementById('batchMigrateTargetCancelBtn');
            if (batchMigrateTargetCancelBtn) {
                batchMigrateTargetCancelBtn.addEventListener('click', () => {
                    this.pendingBatchDelete = null;
                    hideModal('batchMigrateTargetModal');
                });
            }

        },

        async load() {
            try {
                const data = await api.getSettings();
                this.state.settings = data;
                this.state.editingColors = JSON.parse(JSON.stringify(data.marker_colors || DEFAULT_MARKER_COLORS));
                this.state.editingRules = JSON.parse(JSON.stringify(data.marker_rules || []));
                this.state.editingMapDisplay = this.normalizeMapDisplay(data.map_display);
                this.state.editingBatches = Array.isArray(data.batches) ? [...data.batches] : [];
                this.state.loaded = true;
                this.renderAll();
            } catch (err) {
                showToast('加载设置失败: ' + (err.message || '未知错误'), 'error');
            }
        },

        normalizeMapDisplay(input) {
            const src = (input && typeof input === 'object') ? input : {};
            return {
                zoom_indicator_visible: src.zoom_indicator_visible !== false,
                label_hide_zoom_threshold: clampInt(
                    src.label_hide_zoom_threshold,
                    DEFAULT_MAP_DISPLAY.label_hide_zoom_threshold,
                    MAP_DISPLAY_LIMITS.label_hide_zoom_threshold
                ),
                viewport_culling_threshold: clampInt(
                    src.viewport_culling_threshold,
                    DEFAULT_MAP_DISPLAY.viewport_culling_threshold,
                    MAP_DISPLAY_LIMITS.viewport_culling_threshold
                ),
                always_show_labels: !!src.always_show_labels,
                default_zoom: clampInt(
                    src.default_zoom,
                    DEFAULT_MAP_DISPLAY.default_zoom,
                    MAP_DISPLAY_LIMITS.default_zoom
                )
            };
        },

        renderAll() {
            this.renderAmapSection();
            this.renderMarkerColors();
            this.renderMarkerRules();
            this.renderMapDisplay();
            this.renderBatches();
        },

        renderAmapSection() {
            const amap = (this.state.settings && this.state.settings.amap) || {};
            const keyEl = document.getElementById('amapKeyCurrent');
            const secEl = document.getElementById('amapSecurityCurrent');
            if (keyEl) {
                keyEl.textContent = amap.has_key ? (amap.key_masked || '****') : '未设置';
            }
            if (secEl) {
                secEl.textContent = amap.has_security_code ? (amap.security_code_masked || '****') : '未设置';
            }
            const keyInput = document.getElementById('amapKeyInput');
            const securityInput = document.getElementById('amapSecurityInput');
            const androidKeyEl = document.getElementById('amapAndroidKeyCurrent');
            if (androidKeyEl) {
                androidKeyEl.textContent = amap.has_android_key ? (amap.android_key_masked || '****') : '未设置';
            }
            const androidKeyInput = document.getElementById('amapAndroidKeyInput');
            if (keyInput) keyInput.value = '';
            if (securityInput) securityInput.value = '';
            if (androidKeyInput) androidKeyInput.value = '';
        },

        renderMarkerColors() {
            const grid = document.getElementById('markerColorsGrid');
            if (!grid) return;
            const colors = this.state.editingColors;
            grid.innerHTML = MARKER_ORDER.map(key => {
                const color = colors[key] || DEFAULT_MARKER_COLORS[key];
                const label = MARKER_LABELS[key] || key;
                return `
                    <div class="marker-color-card" data-marker-key="${escapeHtml(key)}">
                        <div class="marker-color-header">
                            <span class="marker-color-name">${escapeHtml(label)}</span>
                            <span class="marker-color-key">${escapeHtml(key)}</span>
                        </div>
                        <div class="marker-color-body">
                            <div class="marker-color-fields">
                                <div class="marker-color-field">
                                    <label>外圈（大圆）</label>
                                    <div class="color-input-group">
                                        <input type="color" class="color-picker" data-role="outer" value="${escapeHtml(color.outer)}">
                                        <input type="text" class="color-hex" data-role="outer" value="${escapeHtml(color.outer.toUpperCase())}" maxlength="7">
                                    </div>
                                </div>
                                <div class="marker-color-field">
                                    <label>内圈（高光）</label>
                                    <div class="color-input-group">
                                        <input type="color" class="color-picker" data-role="inner" value="${escapeHtml(color.inner)}">
                                        <input type="text" class="color-hex" data-role="inner" value="${escapeHtml(color.inner.toUpperCase())}" maxlength="7">
                                    </div>
                                </div>
                            </div>
                            <div class="marker-color-preview" data-role="preview">${buildMarkerSvg(color.outer, color.inner)}</div>
                        </div>
                    </div>
                `;
            }).join('');

            grid.querySelectorAll('.marker-color-card').forEach(card => {
                const key = card.dataset.markerKey;
                const outerPicker = card.querySelector('.color-picker[data-role="outer"]');
                const outerHex = card.querySelector('.color-hex[data-role="outer"]');
                const innerPicker = card.querySelector('.color-picker[data-role="inner"]');
                const innerHex = card.querySelector('.color-hex[data-role="inner"]');
                const preview = card.querySelector('[data-role="preview"]');

                const updatePreview = () => {
                    const outer = normalizeHex(outerPicker.value, DEFAULT_MARKER_COLORS[key].outer);
                    const inner = normalizeHex(innerPicker.value, DEFAULT_MARKER_COLORS[key].inner);
                    preview.innerHTML = buildMarkerSvg(outer, inner);
                    this.state.editingColors[key] = { outer, inner };
                };

                outerPicker.addEventListener('input', () => {
                    outerHex.value = outerPicker.value.toUpperCase();
                    updatePreview();
                });
                innerPicker.addEventListener('input', () => {
                    innerHex.value = innerPicker.value.toUpperCase();
                    updatePreview();
                });
                outerHex.addEventListener('input', () => {
                    if (isValidHex(outerHex.value)) {
                        outerPicker.value = outerHex.value;
                        updatePreview();
                    }
                });
                innerHex.addEventListener('input', () => {
                    if (isValidHex(innerHex.value)) {
                        innerPicker.value = innerHex.value;
                        updatePreview();
                    }
                });
                outerHex.addEventListener('blur', () => {
                    if (!isValidHex(outerHex.value)) {
                        outerHex.value = outerPicker.value.toUpperCase();
                    }
                });
                innerHex.addEventListener('blur', () => {
                    if (!isValidHex(innerHex.value)) {
                        innerHex.value = innerPicker.value.toUpperCase();
                    }
                });
            });
        },

        renderMarkerRules() {
            const list = document.getElementById('markerRulesList');
            if (!list) return;
            const rules = this.state.editingRules;
            list.innerHTML = MARKER_ORDER.map(key => {
                const rule = rules.find(r => r.markerKey === key) || {
                    markerKey: key,
                    enabled: false,
                    logic: 'and',
                    conditions: []
                };
                return this.buildRuleCardHtml(rule);
            }).join('');

            list.querySelectorAll('.marker-rule-card').forEach(card => {
                this.bindRuleCardEvents(card);
            });
        },

        buildRuleCardHtml(rule) {
            const key = rule.markerKey;
            const label = MARKER_LABELS[key] || key;
            const enabled = !!rule.enabled;
            const logic = rule.logic === 'or' ? 'or' : 'and';
            const conditions = Array.isArray(rule.conditions) ? rule.conditions : [];
            const color = (this.state.editingColors[key] || DEFAULT_MARKER_COLORS[key]);

            const conditionsHtml = conditions.map((cond, idx) => {
                return this.buildConditionRowHtml(cond, idx, conditions.length, logic);
            }).join('');

            return `
                <div class="marker-rule-card" data-marker-key="${escapeHtml(key)}">
                    <div class="marker-rule-header">
                        <label class="checkbox-label marker-rule-toggle">
                            <input type="checkbox" data-role="enabled" ${enabled ? 'checked' : ''}>
                            <span class="marker-rule-name">${escapeHtml(label)}</span>
                        </label>
                        <span class="marker-rule-key">${escapeHtml(key)}</span>
                        <div class="marker-rule-mini-preview" data-role="preview">${buildMarkerSvg(color.outer, color.inner)}</div>
                    </div>
                    <div class="marker-rule-body" ${enabled ? '' : 'style="display:none"'}>
                        <div class="marker-rule-conditions" data-role="conditions">
                            ${conditionsHtml}
                        </div>
                        <div class="marker-rule-actions">
                            <button type="button" class="btn-sm btn-add-condition" data-role="add-condition">+ 添加条件</button>
                        </div>
                        <p class="hint marker-rule-hint">最多 2 个条件。多条件间关系：
                            <select class="rule-logic-select" data-role="logic">
                                <option value="and" ${logic === 'and' ? 'selected' : ''}>且 (AND)</option>
                                <option value="or" ${logic === 'or' ? 'selected' : ''}>或 (OR)</option>
                            </select>
                        </p>
                    </div>
                </div>
            `;
        },

        buildConditionRowHtml(cond, idx, total, logic) {
            const field = cond.field || 'color';
            const value = cond.value || '';
            const fieldOptions = Object.keys(RULE_FIELD_LABELS).map(f => {
                const matchedValueOptions = RULE_FIELD_OPTIONS[f] || [];
                const valueMatched = matchedValueOptions.some(o => o.value === value);
                return `<option value="${escapeHtml(f)}" ${f === field ? 'selected' : ''}>${escapeHtml(RULE_FIELD_LABELS[f])}</option>`;
            }).join('');
            const valueOptions = (RULE_FIELD_OPTIONS[field] || []).map(o => {
                return `<option value="${escapeHtml(o.value)}" ${o.value === value ? 'selected' : ''}>${escapeHtml(o.label)}</option>`;
            }).join('');
            const logicLabel = idx === 0 ? '' : `<span class="condition-logic">${logic === 'or' ? '或' : '且'}</span>`;
            return `
                <div class="condition-row" data-role="condition" data-index="${idx}">
                    ${logicLabel}
                    <select class="condition-field" data-role="field">${fieldOptions}</select>
                    <select class="condition-value" data-role="value">${valueOptions}</select>
                    <button type="button" class="btn-sm btn-delete-condition" data-role="delete-condition" title="删除条件">×</button>
                </div>
            `;
        },

        bindRuleCardEvents(card) {
            const key = card.dataset.markerKey;
            const enabledCheckbox = card.querySelector('[data-role="enabled"]');
            const body = card.querySelector('.marker-rule-body');
            const conditionsContainer = card.querySelector('[data-role="conditions"]');
            const addBtn = card.querySelector('[data-role="add-condition"]');
            const logicSelect = card.querySelector('[data-role="logic"]');

            const getRule = () => {
                let rule = this.state.editingRules.find(r => r.markerKey === key);
                if (!rule) {
                    rule = { markerKey: key, enabled: false, logic: 'and', conditions: [] };
                    this.state.editingRules.push(rule);
                }
                if (!Array.isArray(rule.conditions)) rule.conditions = [];
                return rule;
            };

            enabledCheckbox.addEventListener('change', () => {
                const rule = getRule();
                rule.enabled = enabledCheckbox.checked;
                body.style.display = enabledCheckbox.checked ? '' : 'none';
            });

            const refreshConditions = () => {
                const rule = getRule();
                const logic = rule.logic === 'or' ? 'or' : 'and';
                conditionsContainer.innerHTML = rule.conditions.map((cond, idx) => {
                    return this.buildConditionRowHtml(cond, idx, rule.conditions.length, logic);
                }).join('');
                conditionsContainer.querySelectorAll('.condition-row').forEach(row => {
                    this.bindConditionRowEvents(row, key);
                });
            };

            addBtn.addEventListener('click', () => {
                const rule = getRule();
                if (rule.conditions.length >= 2) {
                    showToast('每个规则最多 2 个条件', 'warning');
                    return;
                }
                rule.conditions.push({ field: 'color', value: 'green' });
                refreshConditions();
            });

            logicSelect.addEventListener('change', () => {
                const rule = getRule();
                rule.logic = logicSelect.value === 'or' ? 'or' : 'and';
                refreshConditions();
            });

            conditionsContainer.querySelectorAll('.condition-row').forEach(row => {
                this.bindConditionRowEvents(row, key);
            });
        },

        bindConditionRowEvents(row, ruleKey) {
            const fieldSelect = row.querySelector('[data-role="field"]');
            const valueSelect = row.querySelector('[data-role="value"]');
            const deleteBtn = row.querySelector('[data-role="delete-condition"]');
            const idx = Number(row.dataset.index);

            const getRule = () => {
                return this.state.editingRules.find(r => r.markerKey === ruleKey);
            };

            fieldSelect.addEventListener('change', () => {
                const rule = getRule();
                if (!rule || !rule.conditions[idx]) return;
                const newField = fieldSelect.value;
                rule.conditions[idx].field = newField;
                // 字段切换后，重置 value 为该字段第一个选项
                const firstOption = (RULE_FIELD_OPTIONS[newField] || [])[0];
                rule.conditions[idx].value = firstOption ? firstOption.value : '';
                // 重新渲染该行的 value 下拉
                const valueOptions = (RULE_FIELD_OPTIONS[newField] || []).map(o => {
                    return `<option value="${escapeHtml(o.value)}" ${o.value === rule.conditions[idx].value ? 'selected' : ''}>${escapeHtml(o.label)}</option>`;
                }).join('');
                valueSelect.innerHTML = valueOptions;
            });

            valueSelect.addEventListener('change', () => {
                const rule = getRule();
                if (!rule || !rule.conditions[idx]) return;
                rule.conditions[idx].value = valueSelect.value;
            });

            deleteBtn.addEventListener('click', () => {
                const rule = getRule();
                if (!rule) return;
                rule.conditions.splice(idx, 1);
                // 重新渲染整个规则卡片的条件区
                const card = row.closest('.marker-rule-card');
                if (card) {
                    const conditionsContainer = card.querySelector('[data-role="conditions"]');
                    const logic = rule.logic === 'or' ? 'or' : 'and';
                    conditionsContainer.innerHTML = rule.conditions.map((cond, i) => {
                        return this.buildConditionRowHtml(cond, i, rule.conditions.length, logic);
                    }).join('');
                    conditionsContainer.querySelectorAll('.condition-row').forEach(r => {
                        this.bindConditionRowEvents(r, ruleKey);
                    });
                }
            });
        },

        async handleAmapSubmit() {
            const keyInput = document.getElementById('amapKeyInput');
            const securityInput = document.getElementById('amapSecurityInput');
            const androidKeyInput = document.getElementById('amapAndroidKeyInput');
            const payload = {};

            if (keyInput && keyInput.value.trim()) {
                payload.key = keyInput.value.trim();
            }
            if (securityInput && securityInput.value.trim()) {
                payload.security_code = securityInput.value.trim();
            }
            if (androidKeyInput && androidKeyInput.value.trim()) {
                payload.android_key = androidKeyInput.value.trim();
            }
            if (Object.keys(payload).length === 0) {
                showToast('请输入要修改的内容', 'warning');
                return;
            }

            try {
                const result = await api.updateAmapSettings(payload);
                this.state.settings = result.settings;
                this.renderAmapSection();
                showToast('API 配置已保存到 .env/config.env', 'success');
            } catch (err) {
                showToast('保存失败: ' + (err.message || '未知错误'), 'error');
            }
        },

        handleMarkerColorsReset() {
            this.state.editingColors = JSON.parse(JSON.stringify(DEFAULT_MARKER_COLORS));
            this.renderMarkerColors();
            // 同步规则卡片的预览
            this.refreshRulePreviews();
            showToast('已恢复为默认颜色（需点击保存才生效）', 'info');
        },

        refreshRulePreviews() {
            const list = document.getElementById('markerRulesList');
            if (!list) return;
            list.querySelectorAll('.marker-rule-card').forEach(card => {
                const key = card.dataset.markerKey;
                const preview = card.querySelector('[data-role="preview"]');
                const color = this.state.editingColors[key] || DEFAULT_MARKER_COLORS[key];
                if (preview) preview.innerHTML = buildMarkerSvg(color.outer, color.inner);
            });
        },

        async handleMarkerColorsSave() {
            try {
                const result = await api.updateMarkerColors(this.state.editingColors);
                this.state.settings = result.settings;
                this.state.editingColors = JSON.parse(JSON.stringify(result.settings.marker_colors));
                this.renderMarkerColors();
                this.refreshRulePreviews();
                showToast('图标颜色已保存并生效', 'success');
            } catch (err) {
                showToast('保存失败: ' + (err.message || '未知错误'), 'error');
            }
        },

        async handleMarkerRulesSave() {
            // 提交前同步当前 DOM 中的规则状态到 state
            this.syncRulesFromDom();
            try {
                const result = await api.updateMarkerRules(this.state.editingRules);
                this.state.settings = result.settings;
                this.state.editingRules = JSON.parse(JSON.stringify(result.settings.marker_rules));
                this.renderMarkerRules();
                showToast('匹配规则已保存', 'success');
            } catch (err) {
                showToast('保存失败: ' + (err.message || '未知错误'), 'error');
            }
        },

        syncRulesFromDom() {
            const list = document.getElementById('markerRulesList');
            if (!list) return;
            const rules = [];
            list.querySelectorAll('.marker-rule-card').forEach(card => {
                const key = card.dataset.markerKey;
                const enabled = card.querySelector('[data-role="enabled"]').checked;
                const logicSelect = card.querySelector('[data-role="logic"]');
                const logic = logicSelect && logicSelect.value === 'or' ? 'or' : 'and';
                const conditions = [];
                card.querySelectorAll('.condition-row').forEach(row => {
                    const field = row.querySelector('[data-role="field"]').value;
                    const value = row.querySelector('[data-role="value"]').value;
                    if (field && value) {
                        conditions.push({ field, value });
                    }
                });
                rules.push({ markerKey: key, enabled, logic, conditions });
            });
            this.state.editingRules = rules;
        },

        // 当颜色保存后，规则卡片预览需要更新（外部调用）
        onColorsChanged() {
            this.refreshRulePreviews();
        },

        renderMapDisplay() {
            const cfg = this.state.editingMapDisplay || this.normalizeMapDisplay(null);
            const visCheckbox = document.getElementById('mapDisplayZoomIndicatorVisible');
            const alwaysCheckbox = document.getElementById('mapDisplayAlwaysShowLabels');
            const thresholdInput = document.getElementById('mapDisplayLabelThreshold');
            const cullingInput = document.getElementById('mapDisplayCullingThreshold');
            const defaultZoomInput = document.getElementById('mapDisplayDefaultZoom');
            if (visCheckbox) visCheckbox.checked = !!cfg.zoom_indicator_visible;
            if (alwaysCheckbox) alwaysCheckbox.checked = !!cfg.always_show_labels;
            if (thresholdInput) thresholdInput.value = cfg.label_hide_zoom_threshold;
            if (cullingInput) cullingInput.value = cfg.viewport_culling_threshold;
            if (defaultZoomInput) defaultZoomInput.value = cfg.default_zoom;
        },

        collectMapDisplayFromForm() {
            const visCheckbox = document.getElementById('mapDisplayZoomIndicatorVisible');
            const alwaysCheckbox = document.getElementById('mapDisplayAlwaysShowLabels');
            const thresholdInput = document.getElementById('mapDisplayLabelThreshold');
            const cullingInput = document.getElementById('mapDisplayCullingThreshold');
            const defaultZoomInput = document.getElementById('mapDisplayDefaultZoom');
            return {
                zoom_indicator_visible: visCheckbox ? !!visCheckbox.checked : true,
                always_show_labels: alwaysCheckbox ? !!alwaysCheckbox.checked : false,
                label_hide_zoom_threshold: clampInt(
                    thresholdInput ? thresholdInput.value : DEFAULT_MAP_DISPLAY.label_hide_zoom_threshold,
                    DEFAULT_MAP_DISPLAY.label_hide_zoom_threshold,
                    MAP_DISPLAY_LIMITS.label_hide_zoom_threshold
                ),
                viewport_culling_threshold: clampInt(
                    cullingInput ? cullingInput.value : DEFAULT_MAP_DISPLAY.viewport_culling_threshold,
                    DEFAULT_MAP_DISPLAY.viewport_culling_threshold,
                    MAP_DISPLAY_LIMITS.viewport_culling_threshold
                ),
                default_zoom: clampInt(
                    defaultZoomInput ? defaultZoomInput.value : DEFAULT_MAP_DISPLAY.default_zoom,
                    DEFAULT_MAP_DISPLAY.default_zoom,
                    MAP_DISPLAY_LIMITS.default_zoom
                )
            };
        },

        handleMapDisplayReset() {
            this.state.editingMapDisplay = this.normalizeMapDisplay(DEFAULT_MAP_DISPLAY);
            this.renderMapDisplay();
            showToast('已恢复为默认地图显示配置（需点击保存才生效）', 'info');
        },

        async handleMapDisplaySave() {
            const payload = this.collectMapDisplayFromForm();
            this.state.editingMapDisplay = payload;
            try {
                const result = await api.updateMapDisplay(payload);
                this.state.settings = result.settings;
                this.state.editingMapDisplay = this.normalizeMapDisplay(result.settings.map_display);
                this.renderMapDisplay();
                showToast('地图显示配置已保存，刷新地图页后生效', 'success');
            } catch (err) {
                showToast('保存失败: ' + (err.message || '未知错误'), 'error');
            }
        },

        renderBatches() {
            const list = document.getElementById('batchesList');
            if (!list) return;
            const batches = this.state.editingBatches || [];
            if (batches.length === 0) {
                list.innerHTML = '<p class="hint">暂无批次，点击"添加批次"新增。</p>';
            } else {
                list.innerHTML = batches.map((name, idx) => `
                    <div class="batch-chip" data-index="${idx}">
                        <span class="batch-drag-handle" title="长按拖拽排序">⠿</span>
                        <input type="text" class="batch-input" data-index="${idx}" value="${escapeHtml(name)}" placeholder="批次名称" maxlength="40">
                        <button type="button" class="batch-delete" data-index="${idx}" title="删除批次" aria-label="删除批次">×</button>
                    </div>
                `).join('');
            }
            this.bindBatchesListEvents();
            this.bindBatchDragSort();
        },

        bindBatchesListEvents() {
            const list = document.getElementById('batchesList');
            if (!list) return;
            list.querySelectorAll('.batch-input').forEach(input => {
                input.addEventListener('input', () => {
                    const idx = Number(input.dataset.index);
                    this.state.editingBatches[idx] = input.value;
                });
            });
            list.querySelectorAll('.batch-delete').forEach(btn => {
                btn.addEventListener('click', () => {
                    const idx = Number(btn.dataset.index);
                    this.handleBatchDelete(idx);
                });
            });
        },

        bindBatchDragSort() {
            const list = document.getElementById('batchesList');
            if (!list) return;
            list.querySelectorAll('.batch-drag-handle').forEach(handle => {
                handle.addEventListener('pointerdown', (e) => {
                    e.preventDefault();
                    const chip = handle.closest('.batch-chip');
                    if (!chip) return;
                    const fromIndex = Number(chip.dataset.index);
                    let started = false;
                    let ghost = null;
                    const startX = e.clientX;
                    const startY = e.clientY;

                    const moveGhost = (ev) => {
                        if (!ghost) return;
                        ghost.style.left = `${ev.clientX - chip.offsetWidth / 2}px`;
                        ghost.style.top = `${ev.clientY - 22}px`;
                    };

                    const highlightTarget = (ev) => {
                        list.querySelectorAll('.batch-chip').forEach(c => c.classList.remove('drag-over'));
                        const target = document.elementFromPoint(ev.clientX, ev.clientY);
                        const targetChip = target ? target.closest('.batch-chip') : null;
                        if (targetChip && targetChip !== chip) targetChip.classList.add('drag-over');
                    };

                    const cleanup = () => {
                        clearTimeout(timer);
                        chip.classList.remove('dragging');
                        list.querySelectorAll('.batch-chip').forEach(c => c.classList.remove('drag-over'));
                        if (ghost) ghost.remove();
                        window.removeEventListener('pointermove', onMove);
                        window.removeEventListener('pointerup', onUp);
                        window.removeEventListener('pointercancel', onUp);
                    };

                    const onMove = (ev) => {
                        if (!started) {
                            if (Math.abs(ev.clientX - startX) > 8 || Math.abs(ev.clientY - startY) > 8) {
                                cleanup();
                            }
                            return;
                        }
                        moveGhost(ev);
                        highlightTarget(ev);
                    };

                    const onUp = (ev) => {
                        if (started) {
                            const target = document.elementFromPoint(ev.clientX, ev.clientY);
                            const targetChip = target ? target.closest('.batch-chip') : null;
                            if (targetChip && targetChip !== chip) {
                                const toIndex = Number(targetChip.dataset.index);
                                const batches = [...(this.state.editingBatches || [])];
                                const [moved] = batches.splice(fromIndex, 1);
                                batches.splice(toIndex, 0, moved);
                                this.state.editingBatches = batches;
                                this.renderBatches();
                            }
                        }
                        cleanup();
                    };

                    const timer = setTimeout(() => {
                        started = true;
                        chip.classList.add('dragging');
                        ghost = chip.cloneNode(true);
                        ghost.classList.add('batch-chip-ghost');
                        ghost.style.width = `${chip.offsetWidth}px`;
                        document.body.appendChild(ghost);
                        moveGhost(e);
                    }, 400);

                    window.addEventListener('pointermove', onMove);
                    window.addEventListener('pointerup', onUp);
                    window.addEventListener('pointercancel', onUp);
                });
            });
        },

        async handleBatchDelete(idx) {
            const batches = this.state.editingBatches || [];
            const name = String(batches[idx] || '').trim();
            if (!name) {
                this.removeBatchAtIndex(idx);
                return;
            }
            try {
                const usage = await api.getBatchUsage(name);
                const count = Number(usage.count) || 0;
                if (count > 0) {
                    this.state.pendingBatchDelete = { idx, name, count };
                    const text = document.getElementById('batchMigrateConfirmText');
                    if (text) {
                        text.textContent = `批次「${name}」关联了 ${count} 个点位。是否将这些点位关联到其它条目？`;
                    }
                    showModal('batchMigrateConfirmModal');
                } else {
                    this.removeBatchAtIndex(idx);
                }
            } catch (err) {
                showToast('查询批次关联失败: ' + (err.message || '未知错误'), 'error');
            }
        },

        removeBatchAtIndex(idx) {
            const batches = [...(this.state.editingBatches || [])];
            batches.splice(idx, 1);
            this.state.editingBatches = batches;
            this.renderBatches();
        },

        openBatchMigrateTarget() {
            const pending = this.state.pendingBatchDelete;
            if (!pending) return;
            hideModal('batchMigrateConfirmModal');
            const remaining = (this.state.editingBatches || [])
                .map(name => String(name || '').trim())
                .filter(name => name && name !== pending.name);
            const select = document.getElementById('batchMigrateTargetSelect');
            if (select) {
                select.innerHTML = [
                    '<option value="">未指定批次</option>',
                    ...remaining.map(name => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`)
                ].join('');
            }
            const hint = document.getElementById('batchMigrateTargetHint');
            if (hint) {
                hint.textContent = `将「${pending.name}」关联的 ${pending.count} 个点位迁移到：`;
            }
            showModal('batchMigrateTargetModal');
        },

        async confirmBatchMigrate() {
            const pending = this.state.pendingBatchDelete;
            if (!pending) return;
            const select = document.getElementById('batchMigrateTargetSelect');
            const target = select ? select.value : '';
            try {
                await api.migrateBatch(pending.name, target);
                this.state.pendingBatchDelete = null;
                hideModal('batchMigrateTargetModal');
                this.removeBatchAtIndex(pending.idx);
                showToast(`已迁移 ${pending.count} 个点位并删除批次「${pending.name}」`, 'success');
            } catch (err) {
                showToast('迁移失败: ' + (err.message || '未知错误'), 'error');
            }
        },

        cancelBatchMigration() {
            const pending = this.state.pendingBatchDelete;
            if (!pending) return;
            this.state.pendingBatchDelete = null;
            hideModal('batchMigrateConfirmModal');
            // 用户选择"否"：仅删除批次，关联点位保留原批次值
            this.removeBatchAtIndex(pending.idx);
        },

        handleBatchAdd() {
            this.state.editingBatches = this.state.editingBatches || [];
            this.state.editingBatches.push('');
            this.renderBatches();
            const inputs = document.querySelectorAll('#batchesList .batch-input');
            if (inputs.length) inputs[inputs.length - 1].focus();
        },

        async handleBatchesSave() {
            const batches = (this.state.editingBatches || [])
                .map(name => String(name || '').trim())
                .filter(Boolean);
            const unique = Array.from(new Set(batches));
            try {
                const result = await api.updateBatches(unique);
                this.state.settings = result.settings;
                this.state.editingBatches = Array.isArray(result.settings.batches)
                    ? [...result.settings.batches]
                    : [];
                this.renderBatches();
                showToast('批次列表已保存', 'success');
            } catch (err) {
                showToast('保存失败: ' + (err.message || '未知错误'), 'error');
            }
        }
    };

    window.SettingsPanel = SettingsPanel;

    document.addEventListener('DOMContentLoaded', () => {
        SettingsPanel.init();
    });
})();
