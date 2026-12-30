'use strict';

const path = require('node:path');
const { execFile } = require('node:child_process');
const { extractWatermarkFields } = require('./watermark-ocr-fields');

const MAX_OCR_BYTES = 10 * 1024 * 1024;
// Leave room for two CPU passes on modest hardware, well under the mobile client read deadlines.
const OCR_TIMEOUT_MS = 22_000;
const PNG_HEADER = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const worker = path.join(__dirname, '..', 'scripts', 'watermark-ocr.py');

class WatermarkOCRError extends Error {
    constructor(status, code, message) {
        super(message);
        this.status = status;
        this.code = code;
    }
}

function imageFormat(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
    if (buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) return 'JPEG';
    if (PNG_HEADER.equals(buffer.subarray(0, PNG_HEADER.length))) return 'PNG';
    if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'WEBP';
    return null;
}

function watermarkReply(fields, partial) {
    const { lng, lat, name } = fields;
    const hasCoordinates = Number.isFinite(lng) && Number.isFinite(lat);
    if ((!hasCoordinates && !name) || (!partial && (!hasCoordinates || !name))) {
        throw new WatermarkOCRError(422, 'WATERMARK_OCR_UNCLEAR', '未能识别清晰的经纬度和段落名称，请换一张清晰的水印照片或手动填写');
    }
    return { success: true, lng: hasCoordinates ? lng : null, lat: hasCoordinates ? lat : null, name, ...(partial ? { source: 'ocr' } : {}) };
}

let processing = false;
async function recognizeWatermarkPhoto(input) {
    const format = imageFormat(input);
    if (!format) throw new WatermarkOCRError(415, 'WATERMARK_OCR_FORMAT', '请选择有效的 JPG、PNG 或 WebP 图片');
    if (input.length > MAX_OCR_BYTES) throw new WatermarkOCRError(413, 'WATERMARK_OCR_SIZE', '水印图片不能超过 10 MB');
    const executable = process.env.GIS_OCR_PYTHON || '/opt/gis-ocr/0.3.1/venv/bin/python';
    if (!path.isAbsolute(executable)) throw new Error('GIS_OCR_PYTHON must be absolute');
    if (processing) throw new WatermarkOCRError(503, 'WATERMARK_OCR_BUSY', '水印识别繁忙，请稍后重试');
    processing = true;
    try {
        const passes = await new Promise((resolve, reject) => {
            // Mount only the interpreter, wheel environment and worker. No network, service data or host /proc.
            const venv = path.dirname(path.dirname(executable));
            const args = ['--unshare-all', '--die-with-parent', '--new-session', '--cap-drop', 'ALL',
                '--ro-bind', '/usr', '/usr', '--ro-bind', '/lib', '/lib', '--ro-bind', '/lib64', '/lib64',
                '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp', '--chdir', '/tmp',
                '--ro-bind', venv, '/ocr/venv', '--ro-bind', worker, '/ocr/worker.py',
                '--uid', '65534', '--gid', '65534', '--', `/ocr/venv/bin/${path.basename(executable)}`,
                '-I', '-B', '/ocr/worker.py', format];
            const child = execFile('/usr/bin/bwrap', args, {
                env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', HOME: '/nonexistent', OMP_NUM_THREADS: '1', OPENBLAS_NUM_THREADS: '1' },
                maxBuffer: 256 * 1024,
                timeout: OCR_TIMEOUT_MS,
                killSignal: 'SIGKILL'
            }, (error, stdout) => {
                if (error) {
                    if (error.killed && error.signal === 'SIGKILL') {
                        return reject(new WatermarkOCRError(503, 'WATERMARK_OCR_TIMEOUT', '图片识别超时，请重试或手动填写'));
                    }
                    const rejected = error.code === 2;
                    return reject(new WatermarkOCRError(rejected ? 422 : 503,
                        rejected ? 'WATERMARK_OCR_INVALID_IMAGE' : 'WATERMARK_OCR_UNAVAILABLE',
                        rejected ? '图片损坏、分辨率过高或不是单张照片' : '图片识别暂不可用，请稍后再试或手动填写'));
                }
                try {
                    const output = JSON.parse(stdout);
                    if (!Array.isArray(output.passes)) throw new Error('Invalid result');
                    resolve(output.passes);
                } catch {
                    reject(new WatermarkOCRError(503, 'WATERMARK_OCR_UNAVAILABLE', '图片识别暂不可用，请稍后再试或手动填写'));
                }
            });
            // The child may reject a file or fail to start before consuming stdin.
            child.stdin?.on('error', () => {});
            child.stdin?.end(input);
        });
        return extractWatermarkFields(passes);
    } finally {
        processing = false;
    }
}

module.exports = { MAX_OCR_BYTES, WatermarkOCRError, imageFormat, watermarkReply, recognizeWatermarkPhoto, extractWatermarkFields };
