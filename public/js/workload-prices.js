(function () {
    'use strict';

    const section = document.getElementById('workloadPricesSection');
    if (!section) return;
    const form = document.getElementById('workloadPricesForm');
    const grid = document.getElementById('workloadPriceFields');
    const save = document.getElementById('saveWorkloadPrices');
    const status = document.getElementById('workloadPricesStatus');
    let entries = [];
    let loading = false;

    function setDisabled(disabled) {
        save.disabled = disabled;
        entries.forEach(({ input }) => { input.disabled = disabled; });
    }

    function showPrices({ fields, prices }) {
        if (!Array.isArray(fields) || !fields.length) throw new Error('未收到工作量项目');
        const rows = [];
        entries = fields.map(({ key, label }) => {
            const row = document.createElement('label');
            row.className = 'form-group';
            const caption = document.createElement('span');
            caption.textContent = label;
            const input = document.createElement('input');
            input.type = 'text';
            input.inputMode = 'decimal';
            input.placeholder = '未设置';
            input.value = prices[key] ?? '';
            row.append(caption, input);
            rows.push(row);
            return { key, label, input };
        });
        grid.replaceChildren(...rows);
    }

    section.addEventListener('toggle', async () => {
        if (!section.open || currentUser?.role !== 'admin' || entries.length || loading) return;
        loading = true;
        status.textContent = '正在加载工作量单价…';
        try {
            showPrices(await api.getAcceptanceWorkloadPrices());
            setDisabled(false);
            status.textContent = '';
        } catch (err) {
            status.textContent = `加载失败：${err.message}。收起后重新展开可重试。`;
        } finally {
            loading = false;
        }
    });

    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (save.disabled || currentUser?.role !== 'admin') return;
        const prices = Object.create(null);
        for (const { key, label, input } of entries) {
            const price = input.value.trim();
            if (!price) continue;
            if (!/^\d{1,8}(?:\.\d{1,3})?$/.test(price)) {
                status.textContent = `${label}：单价须在 0 到 99999999.999 之间，最多 3 位小数。`;
                input.focus();
                return;
            }
            prices[key] = price;
        }

        setDisabled(true);
        status.textContent = '正在保存工作量单价…';
        try {
            showPrices(await api.updateAcceptanceWorkloadPrices(prices));
            status.textContent = '已保存工作量单价。';
        } catch (err) {
            status.textContent = `保存失败：${err.message}`;
        } finally {
            setDisabled(false);
        }
    });
})();
