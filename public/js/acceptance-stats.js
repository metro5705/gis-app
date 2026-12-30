(() => {
    'use strict';
    const batchOf = point => String(point.batch || '').trim();
    const amount = cents => String(cents).padStart(3, '0').replace(/(\d{2})$/, '.$1');

    function byBatch(points, configured = []) {
        const groups = new Map();
        function group(batch) {
            if (!groups.has(batch)) groups.set(batch, { batch, total: 0n, processed: 0n, missing: [], points: [] });
            return groups.get(batch);
        }
        configured.filter(Boolean).forEach(group);
        for (const point of points) {
            const row = group(batchOf(point));
            row.points.push(point);
            if (!Object.keys(point.acceptance_workload).length) row.missing.push(point);
            // Sum the server's per-point rounded amount, not the unrounded line items.
            const cents = BigInt((point.construction_fee || '0.00').replace('.', ''));
            row.total += cents;
            if (point.acceptance_status !== 'pending_acceptance') row.processed += cents;
        }
        const rows = [...groups.values()].filter(row => row.batch);
        if (groups.has('')) rows.push(groups.get(''));
        return rows.map(row => ({ ...row, total: amount(row.total), processed: amount(row.processed) }));
    }

    function quantile(sorted, fraction) {
        const index = (sorted.length - 1) * fraction;
        const lower = Math.floor(index);
        return sorted[lower] + (sorted[Math.ceil(index)] - sorted[lower]) * (index - lower);
    }

    function anomalies(points) {
        const flagged = new Map();
        for (const { key, label } of window.AcceptanceWorkloadConfig.fields) {
            // Missing and zero quantities do not describe a typical job of this type.
            const sample = points.map(p => Math.round(p.acceptance_workload[key] * 1000))
                .filter(n => n > 0).sort((a, b) => a - b);
            if (sample.length < 5) continue;
            const median = quantile(sample, 0.5);
            const q3 = quantile(sample, 0.75);
            const limit = Math.max(2 * median, q3 + 1.5 * (q3 - quantile(sample, 0.25)));
            for (const point of points) {
                const value = point.acceptance_workload[key];
                if (point.workload_reviewed_normal || !(Math.round(value * 1000) > limit)) continue;
                if (!flagged.has(point.id)) flagged.set(point.id, { point, items: [] });
                flagged.get(point.id).items.push({ key, label, value, median: median / 1000, limit: limit / 1000 });
            }
        }
        return [...flagged.values()];
    }

    const shanghai = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit' });
    function monthOf(point) {
        for (const raw of [point.completed_at, point.created_at]) {
            if (!raw) continue;
            const date = new Date(raw);
            if (!Number.isFinite(date.getTime())) continue;
            const parts = shanghai.formatToParts(date);
            return parts.find(p => p.type === 'year').value + '-' + parts.find(p => p.type === 'month').value.padStart(2, '0');
        }
        return '日期不详';
    }

    function materials(points, batch, months) {
        const selected = new Set(months);
        const totals = new Map();
        for (const point of points) {
            if (batch !== null && batchOf(point) !== batch) continue;
            if (selected.size && !selected.has(monthOf(point))) continue;
            for (const [key, value] of Object.entries(point.construction_materials || {})) {
                totals.set(key, (totals.get(key) || 0) + Math.round(Number(value) * 1000));
            }
        }
        return window.ConstructionMaterialConfig.fields.filter(field => totals.get(field.key) > 0)
            .map(field => ({ ...field, total: totals.get(field.key) / 1000 }));
    }

    window.AcceptanceStats = { byBatch, anomalies, monthOf, materials };
})();
