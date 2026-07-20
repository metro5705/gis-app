function normalizeMediaStage(stage) {
    if (stage === 'before') return 'before';
    if (stage === 'after') return 'after';
    if (stage === 'acceptance') return 'acceptance';
    return null;
}

function buildPointMediaExportColumns(pointMedia = [], options = {}) {
    const before = [];
    const after = [];
    const acceptance = [];

    pointMedia.forEach(item => {
        if (!item || !item.filename) return;
        const stage = normalizeMediaStage(item.stage);
        if (!stage) return;
        const target = stage === 'after' ? after : stage === 'acceptance' ? acceptance : before;
        const limit = stage === 'acceptance' ? 9 : 3;
        if (target.length < limit) {
            target.push(String(item.filename));
        }
    });

    const columns = {
        '整治前照片1': before[0] || '空',
        '整治前照片2': before[1] || '空',
        '整治前照片3': before[2] || '空',
        '整治后照片1': after[0] || '空',
        '整治后照片2': after[1] || '空',
        '整治后照片3': after[2] || '空'
    };

    if (options.includeAcceptance) {
        for (let i = 0; i < 9; i++) {
            columns[`验收照片${i + 1}`] = acceptance[i] || '空';
        }
    }

    return columns;
}

module.exports = {
    buildPointMediaExportColumns
};
