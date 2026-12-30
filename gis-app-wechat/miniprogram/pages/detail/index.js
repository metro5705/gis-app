const api = require('../../lib/api.js');
const permissions = require('../../lib/permissions.js');
const support = require('../shared/point-support.js');
const quantities = require('../shared/construction-quantities.js');
const coords = require('../shared/coords.js');

function fileLabel(path) {
  const text = String(path || '');
  const slash = text.lastIndexOf('/');
  return slash >= 0 ? text.slice(slash + 1) : text;
}

Page({
  ...quantities.completionActions(api, permissions, function () { return this.load(); }),
  data: {
    mode: 'construction',
    pointId: '',
    loading: true,
    error: '',
    operationError: '',
    point: null,
    detailRows: [],
    workloadEntries: [],
    completionOpen: false,
    canEditAcceptanceIssue: false,
    issueDraft: '',
    issueChanged: false,
    issueSaving: false,
    mediaSections: [],
    statusLabel: '',
    statusColor: '',
    statusOptions: [],
    canEdit: false,
    canDelete: false,
    canEditProgress: false,
    hasCoordinates: false,
    actionItems: [],
    writableFields: [],
    uploadItems: [],
    hasFailedUploads: false,
    videoVisible: false,
    videoSrc: ''
  },

  onLoad(options) {
    const app = getApp();
    if (app && typeof app.requireSession === 'function') {
      let allowed = true;
      try {
        allowed = app.requireSession();
      } catch (error) {
        allowed = false;
      }
      if (!allowed) return Promise.resolve();
    }
    const mode = support.normalizeMode(options && options.mode);
    const pointId = support.decodeId(options && options.id);
    this._alive = true;
    this._hasShown = false;
    this._mediaPaths = {};
    this._mediaHydrating = false;
    this._processingUploads = false;
    this._uploadSeq = 0;
    this._updatingProgress = false;

    this.setData({ mode, pointId, loading: !!pointId });
    if (!pointId) {
      this.setData({ loading: false, error: '缺少点位 ID' });
      return Promise.resolve();
    }
    if (!support.permissionCanUseMode(permissions, mode)) {
      this.setData({ loading: false, error: '当前账号无权访问该模式' });
      return Promise.resolve();
    }
    wx.setNavigationBarTitle({ title: '点位详情' });
    return this.load();
  },

  onShow() {
    if (this._hasShown && this.data.pointId) {
      this.load();
    }
    this._hasShown = true;
  },

  onUnload() {
    this._alive = false;
  },

  onPullDownRefresh() {
    const done = () => wx.stopPullDownRefresh();
    this.load().then(done).catch(done);
  },

  async load() {
    if (!this.data.pointId) return;
    const firstLoad = !this.data.point;
    if (firstLoad) this.setData({ loading: true });
    try {
      const raw = await api.request(
        `/api/points/${encodeURIComponent(this.data.pointId)}?view_mode=${this.data.mode}`,
        { auth: true }
      );
      if (!this._alive) return;
      const point = support.normalizePoint(raw);
      this.applyPoint(point);
    } catch (error) {
      if (!this._alive) return;
      const info = support.normalizeError(error);
      this.setData({
        loading: false,
        point: null,
        error: info.message || '无法加载点位'
      });
    }
  },

  applyPoint(point) {
    const mode = this.data.mode;
    const canEdit = support.permissionCan(permissions, mode, 'update');
    const canDelete = support.permissionCan(permissions, mode, 'delete');
    const writableFields = support.permissionFields(permissions, mode, 'update');
    const progressField = mode === 'construction' ? 'color' : 'acceptance_status';
    const canEditProgress = canEdit && writableFields.indexOf(progressField) !== -1;
    const needsRectification = point.acceptance_status === 'rectification_required';
    const canEditAcceptanceIssue = mode === 'construction' && needsRectification &&
      canEdit && writableFields.includes('acceptance_issue');

    const detailRows = [];
    if (mode === 'construction') {
      detailRows.push({ label: '派单', value: this.urgencyLabel(point.urgency) });
    }
    detailRows.push({ label: '坐标', value: support.formatCoordinatePair(point.lat, point.lng) });
    if (point.region) detailRows.push({ label: '区域', value: point.region });
    detailRows.push({ label: '批次', value: point.batch || '-' });
    if (mode === 'acceptance' || (needsRectification && !canEditAcceptanceIssue)) {
      detailRows.push({ label: '验收问题', value: point.acceptance_issue || '-' });
    }
    if (point.reporter) detailRows.push({ label: '上报人', value: point.reporter });
    if (point.remark) detailRows.push({ label: '备注', value: point.remark });

    const actionItems = [];
    if (canEdit) actionItems.push({ key: 'edit', label: '编辑点位' });
    if (canDelete) actionItems.push({ key: 'delete', label: '删除点位' });

    const currentStatus = mode === 'construction' ? point.color : point.acceptance_status;
    this.setData({
      loading: false,
      error: '',
      point,
      writableFields,
      detailRows,
      workloadEntries: mode === 'acceptance' ? support.workloadEntries(point.acceptance_workload) : [],
      mediaSections: this.buildMediaSections(point),
      statusLabel: support.statusLabel(mode, currentStatus),
      statusColor: support.statusColor(mode, currentStatus),
      statusOptions: support.statusOptions(mode),
      canEdit,
      canDelete,
      canEditProgress,
      canEditAcceptanceIssue,
      issueDraft: point.acceptance_issue,
      issueChanged: false,
      hasCoordinates: Number.isFinite(Number(point.lat)) && Number.isFinite(Number(point.lng)),
      actionItems
    });
    wx.setNavigationBarTitle({ title: point.name || '点位详情' });
    this.hydrateImages();
  },

  urgencyLabel(key) {
    const labels = support.statuses().urgencyLabels;
    return labels[key] || key || '';
  },

  buildMediaSections(point) {
    const mode = this.data.mode;
    const definitions = [
      { stage: 'before', title: '整治前', key: 'before_images' },
      { stage: 'after', title: '整治后', key: 'after_images' }
    ];
    if (mode !== 'construction') {
      definitions.push({ stage: 'acceptance', title: '验收', key: 'acceptance_images' });
      definitions.push({ stage: 'rectification', title: '验收问题整改照片', key: 'rectification_images' });
    }

    return definitions.map(definition => {
      const permissionMode = support.mediaPermissionMode(mode, definition.stage);
      const items = (point[definition.key] || []).map(raw => {
        const media = support.normalizeMedia(raw);
        return {
          id: media.id,
          filename: media.filename,
          isVideo: support.isVideoFilename(media.filename),
          localPath: this._mediaPaths[media.filename] || '',
          loadFailed: false
        };
      });
      const limit = support.mediaStageLimit(definition.stage);
      const canUpload = support.mediaUploadEnabled() && support.permissionCanMedia(
        permissions, permissionMode, definition.stage, 'upload'
      );
      const canDelete = support.permissionCanMedia(
        permissions, permissionMode, definition.stage, 'delete'
      );
      return {
        stage: definition.stage,
        title: definition.title,
        items,
        count: items.length,
        limit,
        canUpload,
        canDelete,
        showAdd: canUpload && items.length < limit,
        limitText: `已达到本阶段上限（${limit} 个）`
      };
    });
  },

  findSection(stage) {
    return (this.data.mediaSections || []).find(section => section.stage === stage) || null;
  },

  findMedia(stage, id) {
    const section = this.findSection(stage);
    if (!section) return { section: null, item: null };
    return {
      section,
      item: section.items.find(entry => entry.id === id) || null
    };
  },

  applyMediaPath(filename, path) {
    this._mediaPaths[filename] = path;
    const sections = this.data.mediaSections || [];
    for (let s = 0; s < sections.length; s += 1) {
      const items = sections[s].items || [];
      for (let i = 0; i < items.length; i += 1) {
        if (items[i].filename === filename) {
          this.setData({ [`mediaSections[${s}].items[${i}].localPath`]: path });
        }
      }
    }
  },

  markMediaFailed(filename) {
    const sections = this.data.mediaSections || [];
    for (let s = 0; s < sections.length; s += 1) {
      const items = sections[s].items || [];
      for (let i = 0; i < items.length; i += 1) {
        if (items[i].filename === filename) {
          this.setData({ [`mediaSections[${s}].items[${i}].loadFailed`]: true });
        }
      }
    }
  },

  hasUnhydratedImages() {
    return (this.data.mediaSections || []).some(section =>
      (section.items || []).some(item =>
        !item.isVideo && item.filename && !item.localPath && !item.loadFailed
      )
    );
  },

  async hydrateImages() {
    if (this._mediaHydrating) return;
    this._mediaHydrating = true;
    try {
      const targets = [];
      (this.data.mediaSections || []).forEach(section => {
        (section.items || []).forEach(item => {
          if (!item.isVideo && item.filename && !item.localPath) targets.push(item);
        });
      });
      for (let i = 0; i < targets.length; i += 1) {
        if (!this._alive) return;
        const item = targets[i];
        try {
          const path = await api.downloadMedia(item.filename);
          if (!this._alive) return;
          if (path) this.applyMediaPath(item.filename, path);
          else this.markMediaFailed(item.filename);
        } catch (error) {
          if (this._alive) this.markMediaFailed(item.filename);
        }
      }
    } finally {
      this._mediaHydrating = false;
      if (this._alive && this.hasUnhydratedImages()) {
        setTimeout(() => this.hydrateImages(), 0);
      }
    }
  },

  async ensureLocal(item) {
    if (!item) return '';
    if (item.localPath) return item.localPath;
    try {
      const path = await api.downloadMedia(item.filename);
      if (path) {
        this.applyMediaPath(item.filename, path);
        return path;
      }
    } catch (error) {
      // fall through to toast below
    }
    wx.showToast({ title: '媒体下载失败', icon: 'none' });
    return '';
  },

  onAcceptanceIssueInput(event) {
    if (!this.data.canEditAcceptanceIssue || this.data.issueSaving) return;
    const issueDraft = event.detail.value;
    this.setData({ issueDraft, issueChanged: issueDraft.trim() !== this.data.point.acceptance_issue });
  },

  async saveAcceptanceIssue() {
    const point = this.data.point;
    if (!this._alive || !point || this.data.mode !== 'construction' || !this.data.canEditAcceptanceIssue ||
        this.data.issueSaving || this._updatingProgress || this.data.completionOpen) return;
    const text = this.data.issueDraft.trim();
    if (text === point.acceptance_issue) return;
    if (text.length > quantities.MAX_ISSUE_LENGTH) {
      this.setData({ operationError: '验收问题最多 2000 字符' });
      return;
    }
    this.setData({ issueSaving: true });
    try {
      const saved = await api.request(`/api/points/${encodeURIComponent(point.id)}/acceptance-issue?view_mode=construction`,
        { method: 'PUT', data: { acceptance_issue: text } });
      if (!this._alive || this.data.pointId !== point.id) return;
      this.applyPoint(support.normalizePoint(saved));
      this.setData({ operationError: '' });
      wx.showToast({ title: '验收问题已保存', icon: 'success' });
    } catch (error) {
      if (this._alive) this.setData({ operationError: support.normalizeError(error).message || '保存验收问题失败' });
    } finally {
      if (this._alive) this.setData({ issueSaving: false });
    }
  },

  onStatusTap() {
    if (!this.data.canEditProgress) return;
    const options = this.data.statusOptions || [];
    if (!options.length) return;
    wx.showActionSheet({
      itemList: options.map(item => item.label),
      success: result => {
        const option = options[result.tapIndex];
        if (option) this.updateProgress(option.key);
      }
    });
  },

  async updateProgress(status, forceRequirements) {
    if (this._updatingProgress || this.data.completionOpen || this.data.issueSaving || !this.data.point || !this.data.canEditProgress) return;
    this._updatingProgress = true;
    const point = this.data.point;
    const mode = this.data.mode;
    const field = mode === 'construction' ? 'color' : 'acceptance_status';
    const payload = { [field]: status, view_mode: mode };
    if (forceRequirements === true) payload.force_requirements = true;

    try {
      const saved = await api.request(
        `/api/points/${encodeURIComponent(this.data.pointId)}?view_mode=${mode}`,
        { method: 'PUT', data: payload }
      );
      if (!this._alive) return;
      this.setData({ operationError: '' });
      wx.showToast({ title: '已更新', icon: 'success' });
      if (this.offerCompletionQuantities(point, saved)) {
        this.applyPoint(support.normalizePoint(Object.assign({}, point, saved)));
        return;
      }
      await this.load();
    } catch (error) {
      if (!this._alive) return;
      this._updatingProgress = false;
      const info = support.normalizeError(error);
      if (support.isRequirementsError(info) && info.canOverride) {
        wx.showModal({
          title: '缺少必要材料',
          content: `${info.message}\n\n当前账号为管理员，可确认后跳过缺项校验继续保存；该操作会记录到日志。是否继续？`,
          confirmText: '强制保存',
          confirmColor: '#bc231f',
          success: result => {
            if (result.confirm) {
              this.updateProgress(status, true);
            }
          }
        });
      } else {
        this.setData({
          operationError: info.message || '当前角色无权修改该状态'
        });
      }
    } finally {
      this._updatingProgress = false;
    }
  },

  onActions() {
    const items = this.data.actionItems || [];
    if (!items.length) return;
    wx.showActionSheet({
      itemList: items.map(item => item.label),
      success: result => {
        const item = items[result.tapIndex];
        if (!item) return;
        if (item.key === 'edit') this.onEdit();
        if (item.key === 'delete') this.onDelete();
      }
    });
  },

  onEdit() {
    if (!this.data.canEdit) return;
    wx.navigateTo({
      url: `/pages/form/index?id=${encodeURIComponent(this.data.pointId)}&mode=${this.data.mode}`
    });
  },

  onDelete() {
    if (!this.data.canDelete) return;
    wx.showModal({
      title: '确认删除这个点位？',
      content: '点位及其媒体关联将被删除，此操作无法撤销。',
      confirmText: '删除点位',
      confirmColor: '#bc231f',
      success: result => {
        if (result.confirm) this.deletePoint();
      }
    });
  },

  async deletePoint() {
    try {
      await api.request(
        `/api/points/${encodeURIComponent(this.data.pointId)}?view_mode=${this.data.mode}`,
        { method: 'DELETE' }
      );
      if (!this._alive) return;
      wx.showToast({ title: '已删除', icon: 'success' });
      this.goBack();
    } catch (error) {
      const info = support.normalizeError(error);
      this.setData({
        operationError: info.message || '当前角色无权删除该点位'
      });
    }
  },

  onOpenMap() {
    const point = this.data.point;
    if (!point) return;
    const latitude = Number(point.lat);
    const longitude = Number(point.lng);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
    const app = getApp();
    if (app && app.globalData) {
      app.globalData.focusPoint = {
        id: point.id || this.data.pointId,
        latitude,
        longitude
      };
    }
    wx.reLaunch({ url: '/pages/home/index' });
  },

  onNavigate() {
    const point = this.data.point;
    if (!point || !Number.isFinite(Number(point.lat)) || !Number.isFinite(Number(point.lng))) return;
    const target = coords.wgsToGcj(Number(point.lat), Number(point.lng));
    wx.openLocation({
      latitude: target.latitude,
      longitude: target.longitude,
      name: point.name || '点位',
      address: point.region || '',
      scale: 18
    });
  },

  onAddMedia(event) {
    const stage = event && event.currentTarget && event.currentTarget.dataset
      ? event.currentTarget.dataset.stage
      : '';
    const section = this.findSection(stage);
    if (!section || !section.canUpload || section.items.length >= section.limit) return;
    const remaining = section.limit - section.items.length;
    const count = Math.min(9, remaining);
    wx.chooseMedia({
      count,
      mediaType: ['image', 'video'],
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      maxDuration: 60,
      success: result => {
        if (!this._alive) return;
        const files = (result.tempFiles || []).map(file => ({
          path: file.tempFilePath,
          type: file.fileType === 'video'
            || (!file.fileType && support.isVideoFilename(file.tempFilePath))
            ? 'video'
            : 'image',
          size: Number(file.size) || 0
        }));
        this.acceptPickedFiles(files, stage, section.items.length);
      },
      fail: error => {
        if (!this._alive) return;
        const message = String((error && error.errMsg) || '');
        if (message.indexOf('cancel') === -1) {
          this.setData({ operationError: '选择媒体失败' });
        }
      }
    });
  },

  acceptPickedFiles(files, stage, existingCount) {
    const currentLimits = support.limits();
    const accepted = [];
    const rejections = [];
    (files || []).forEach(file => {
      const message = support.validateMediaFile(
        file, stage, existingCount + accepted.length, currentLimits
      );
      if (message) {
        rejections.push(`${fileLabel(file.path)}：${message}`);
      } else {
        accepted.push(file);
      }
    });
    if (rejections.length) {
      this.setData({ operationError: rejections.join('\n') });
    }
    if (accepted.length) this.enqueueUploads(accepted, stage);
  },

  enqueueUploads(files, stage) {
    const items = files.map(file => {
      this._uploadSeq += 1;
      return {
        id: `upload-${this._uploadSeq}`,
        name: fileLabel(file.path),
        path: file.path,
        stage,
        state: 'pending',
        stateText: '等待中'
      };
    });
    this.setData({
      uploadItems: this.data.uploadItems.concat(items)
    });
    this.processUploads();
  },

  updateUploadItem(index, patch) {
    const updates = {};
    Object.keys(patch).forEach(key => {
      updates[`uploadItems[${index}].${key}`] = patch[key];
    });
    this.setData(updates);
    this.setData({
      hasFailedUploads: this.data.uploadItems.some(item => item.state === 'failed')
    });
  },

  async processUploads() {
    if (this._processingUploads) return;
    this._processingUploads = true;
    try {
      while (this._alive) {
        const index = this.data.uploadItems.findIndex(item => item.state === 'pending');
        if (index < 0) break;
        const item = this.data.uploadItems[index];
        this.updateUploadItem(index, { state: 'uploading', stateText: '上传中…' });
        try {
          await api.upload(
            `/api/points/${encodeURIComponent(this.data.pointId)}/images?view_mode=${this.data.mode}`,
            item.path,
            'image',
            { stage: item.stage, view_mode: this.data.mode }
          );
          if (!this._alive) return;
          this.updateUploadItem(index, { state: 'done', stateText: '完成' });
        } catch (error) {
          if (!this._alive) return;
          const info = support.normalizeError(error);
          this.updateUploadItem(index, {
            state: 'failed',
            stateText: info.message || '上传失败'
          });
        }
      }
    } finally {
      this._processingUploads = false;
    }
    if (this._alive) await this.load();
  },

  onRetryUploads() {
    const items = this.data.uploadItems.map(item => (
      item.state === 'failed'
        ? Object.assign({}, item, { state: 'pending', stateText: '等待中' })
        : item
    ));
    this.setData({ uploadItems: items, hasFailedUploads: false });
    this.processUploads();
  },

  onDeleteMedia(event) {
    const dataset = event && event.currentTarget ? event.currentTarget.dataset : {};
    const found = this.findMedia(dataset.stage, dataset.id);
    if (!found.item || !found.section.canDelete) return;
    wx.showModal({
      title: '确认删除这个媒体文件？',
      content: '删除后无法恢复。',
      confirmText: '删除媒体',
      confirmColor: '#bc231f',
      success: result => {
        if (result.confirm) this.deleteMedia(dataset.id);
      }
    });
  },

  async deleteMedia(mediaId) {
    try {
      await api.request(
        `/api/points/${encodeURIComponent(this.data.pointId)}/images/${encodeURIComponent(mediaId)}?view_mode=${this.data.mode}`,
        { method: 'DELETE' }
      );
      if (!this._alive) return;
      wx.showToast({ title: '已删除', icon: 'success' });
      await this.load();
    } catch (error) {
      const info = support.normalizeError(error);
      this.setData({ operationError: info.message || '当前角色无权删除该媒体' });
    }
  },

  async onPreviewMedia(event) {
    const dataset = event && event.currentTarget ? event.currentTarget.dataset : {};
    const found = this.findMedia(dataset.stage, dataset.id);
    if (!found.item) return;
    if (found.item.isVideo) {
      wx.showToast({ title: '正在加载视频…', icon: 'none', duration: 1500 });
      const path = await this.ensureLocal(found.item);
      if (path) this.setData({ videoSrc: path, videoVisible: true });
      return;
    }

    const images = found.section.items.filter(item => !item.isVideo);
    const urls = [];
    let current = '';
    for (let i = 0; i < images.length; i += 1) {
      const path = await this.ensureLocal(images[i]);
      if (path) {
        urls.push(path);
        if (images[i].id === found.item.id) current = path;
      }
    }
    if (!urls.length) return;
    wx.previewImage({
      urls,
      current: current || urls[0]
    });
  },

  onCloseVideo() {
    this.setData({ videoVisible: false, videoSrc: '' });
  },

  noop() {},

  onDismissError() {
    this.setData({ operationError: '' });
  },

  onRetry() {
    this.load();
  },

  goBack() {
    wx.navigateBack({
      delta: 1,
      fail: () => wx.reLaunch({ url: '/pages/home/index' })
    });
  }
});
