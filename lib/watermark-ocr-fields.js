'use strict';

const COORD_LABEL = /经纬度|纬经度|地理坐标|坐标|GPS|经度|纬度|东经|西经|北纬|南纬|longitude|latitude/giu;
const ANGLE = /^([+-]?\d{1,3}(?:\.\d{1,12})?)(?:\s*[°度](?:\s*(\d{1,2}(?:\.\d+)?)\s*['′分](?:\s*(\d{1,2}(?:\.\d+)?)\s*["″秒])?)?)?\s*([NSEW东西南北])?(?![.\d])/iu;
const NAME_LABEL = /^(光缆段落名称|光缆段落|光缆段名称|光缆段|缆段名称|段落名称|段落|中继段名称|中继段|线路名称|传输段|点位名称|工程名称|备注)(?:\s*[:=]\s*|\s+|$)/u;
const OTHER_LABEL = /^(?:经纬度|经度|纬度|GPS|坐标|拍摄时间|时间|日期|地点|位置|地址|天气|海拔|备注)\s*[:=]/iu;

function normalized(text) {
    return text.replace(/″/gu, '"').normalize('NFKC').replace(/−/gu, '-')
        .replace(/(?<=\p{Script=Han})[ \t]+(?=\p{Script=Han})/gu, '').trim();
}

function readAngle(raw, inheritedDirection) {
    let text = raw.trimStart();
    const prefix = text.match(/^([NSEW东西南北])\s*(?=[+\-\d])/iu);
    if (prefix) text = text.slice(prefix[0].length);
    const token = text.match(ANGLE);
    if (!token) return null;
    const remaining = text.slice(token[0].length);
    // Do not reduce an incomplete DMS reading or adjacent number to a plausible decimal degree.
    if (/^\s*[.\d°度′″'"分秒+-]/u.test(remaining)) return null;
    const directionMap = { '东': 'E', '西': 'W', '北': 'N', '南': 'S' };
    const directions = [prefix?.[1], token[4], inheritedDirection].filter(Boolean).map(d => directionMap[d] || d.toUpperCase());
    if (new Set(directions).size > 1) return null;
    const degrees = Number(token[1]);
    const minutes = Number(token[2] || 0), seconds = Number(token[3] || 0);
    if (minutes >= 60 || seconds >= 60 || (token[2] && token[1].includes('.')) || (token[3] && token[2].includes('.'))) return null;
    const direction = directions[0];
    const magnitude = Math.abs(degrees) + minutes / 60 + seconds / 3600;
    if (token[1].startsWith('-') && (direction === 'E' || direction === 'N')) return null;
    const sign = direction === 'W' || direction === 'S' || token[1].startsWith('-') ? -1 : 1;
    return {
        value: Number((magnitude * sign).toFixed(7)),
        axis: direction ? ('EW'.includes(direction) ? 'lng' : 'lat') : null,
        remaining
    };
}

function addAngle(result, axis, angle) {
    if (!angle || (angle.axis && angle.axis !== axis)) return;
    const limit = axis === 'lng' ? 180 : 90;
    if (Math.abs(angle.value) <= limit) result[axis].push(angle.value === 0 ? 0 : angle.value);
}

function collectCoordinates(text, result) {
    const labels = [...text.matchAll(COORD_LABEL)];
    for (const [index, label] of labels.entries()) {
        const kind = label[0].toLowerCase();
        const content = text.slice(label.index + label[0].length, labels[index + 1]?.index)
            .replace(/^\s*(?:\(\s*)?(?:WGS\s*84|GCJ\s*-?\s*02)\s*\)?/iu, '').replace(/^\s*[:=]?\s*/u, '');
        const direction = { '东经': 'E', '西经': 'W', '北纬': 'N', '南纬': 'S' }[kind];
        const first = readAngle(content, direction);
        if (/^(?:经度|东经|西经|longitude)$/u.test(kind)) {
            addAngle(result, 'lng', first);
        } else if (/^(?:纬度|北纬|南纬|latitude)$/u.test(kind)) {
            addAngle(result, 'lat', first);
        } else if (first) {
            const separator = first.remaining.match(/^\s*[,、;／/]\s*/u);
            const second = separator && readAngle(first.remaining.slice(separator[0].length));
            if (!second) continue;
            const ordered = kind === '经纬度' ? 'lng' : (kind === '纬经度' ? 'lat' : null);
            const axis = ordered || first.axis || (second.axis ? (second.axis === 'lng' ? 'lat' : 'lng') : null) ||
                (Math.abs(first.value) > 90 && Math.abs(second.value) <= 90 ? 'lng' :
                    (Math.abs(second.value) > 90 && Math.abs(first.value) <= 90 ? 'lat' : null));
            if (axis) {
                const other = axis === 'lng' ? 'lat' : 'lng';
                if ((first.axis && first.axis !== axis) || (second.axis && second.axis !== other)) continue;
                addAngle(result, axis, first);
                addAngle(result, other, second);
            }
        }
    }
}

function uniqueCoordinate(values) {
    if (values.length === 0) return null;
    const [value] = values;
    return values.every(candidate => Math.abs(candidate - value) <= 0.000001) ? value : null;
}

function readName(value) {
    const name = value.split(/\s*(?:经纬度|经度|纬度|GPS|坐标|拍摄时间|时间|日期|地点|地址|天气|海拔|备注)\s*[:=]/iu, 1)[0].trim();
    return name.length && [...name].length <= 100 && /[\p{L}\p{N}]/u.test(name) && !/[<>\u0000-\u001f\u007f-\u009f]|:\/\//u.test(name) ? name : null;
}

function extractWatermarkFields(passes) {
    const result = { lng: [], lat: [] };
    const sections = new Set(), remarks = new Set();
    for (const pass of Array.isArray(passes) ? passes.slice(0, 3) : []) {
        if (!Array.isArray(pass)) continue;
        const lines = pass.slice(0, 160).map(row => typeof row?.text === 'string' && row.text.length <= 400 &&
            typeof row.confidence === 'number' && row.confidence >= 0.68 ? normalized(row.text) : '');
        for (const [i, line] of lines.entries()) {
            const next = lines[i + 1] || '';
            const labelOnly = /^(?:(?:经纬度|纬经度|经度|纬度|坐标|GPS)\s*[:=]?\s*)$/iu.test(line);
            collectCoordinates(labelOnly && /^[+\-NSEW\d]/iu.test(next) ? `${line} ${next}` : line, result);
            const label = line.match(NAME_LABEL);
            if (label) {
                const value = line.slice(label[0].length).trim();
                const name = readName(value || (next && !OTHER_LABEL.test(next) && !NAME_LABEL.test(next) ? next : ''));
                if (name) (label[1] === '备注' ? remarks : sections).add(name);
            }
        }
    }
    const longitude = uniqueCoordinate(result.lng), latitude = uniqueCoordinate(result.lat);
    const names = sections.size ? sections : remarks;
    return {
        lng: latitude === null ? null : longitude,
        lat: longitude === null ? null : latitude,
        name: names.size === 1 ? [...names][0] : null
    };
}

module.exports = { extractWatermarkFields };
