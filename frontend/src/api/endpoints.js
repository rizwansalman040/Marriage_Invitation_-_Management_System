import { api } from './axios';

async function downloadDraft(path, values, file, format = 'jpeg') {
  const draft = buildTemplateFormData(values, file);
  if (values.guestName) draft.append('guestName', values.guestName);
  const response = await api.post(path, draft, {
    params: { format }, responseType: 'blob', timeout: 120000,
  });
  if (response.data.type !== 'image/' + format) throw new Error('Unexpected card download format');
  return response.data;
}

const data = (promise) => promise.then((response) => {
  if (!response.data || typeof response.data !== 'object' || Array.isArray(response.data)) {
    const error = new Error('Unexpected API response');
    error.normalized = { message: 'The server returned an unexpected response. Refresh the page and try again.', status: response.status, code: 'INVALID_RESPONSE', fieldErrors: {} };
    throw error;
  }
  return response.data;
});
const uploadOptions = { timeout: 90000 };

export const authApi = {
  register: (values) => data(api.post('/auth/register', values)),
  login: (values) => data(api.post('/auth/login', values)),
  logout: () => data(api.post('/auth/logout')),
  me: () => data(api.get('/auth/me')),
};

export const adminApi = {
  getTemplateGif: (id, format = 'gif') => data(api.get(`/admin/templates/${id}/gif-download`, { params: { format }, timeout: 120000 })),
  listMedia: (params) => data(api.get('/admin/media', { params })),
  hideMedia: (id) => data(api.put(`/admin/media/${id}/hidden`)),
  restoreMedia: (id) => data(api.delete(`/admin/media/${id}/hidden`)),
  deleteMedia: (id) => data(api.delete(`/admin/media/${id}`)),
  listHosts: (params) => data(api.get('/admin/hosts', { params })),
  setHostStatus: (id, status) => data(api.patch(`/admin/hosts/${id}/status`, { status })),
  deleteHost: (id) => data(api.delete(`/admin/hosts/${id}`)),
  permanentlyDeleteHost: (id) => data(api.delete(`/admin/hosts/${id}/permanent`)),
  getSummary: () => data(api.get('/admin/dashboard')),
  listInvitations: (params) => data(api.get('/admin/invitations', { params })),
  removeInvitation: (id) => data(api.delete(`/admin/invitations/${id}`)),
  listShared: (page) => data(api.get('/admin/templates/shared', { params: { page, limit: 12 } })),
  downloadDraft: (values, file, format) => downloadDraft('/admin/templates/download', values, file, format),
  listTemplates: (params) => data(api.get('/admin/templates', { params })),
  createTemplate: (values, file) => data(api.post('/admin/templates', buildTemplateFormData(values, file))),
  updateTemplate: (id, values, file) => data(api.put(`/admin/templates/${id}`, buildTemplateFormData(values, file))),
  deleteTemplate: (id) => data(api.delete(`/admin/templates/${id}`)),
  uploadLayer: (file, kind) => data(api.post('/admin/layer-media', buildTemplateFormData({ kind }, file), uploadOptions)),
};

/**
 * Builds the multipart body the template endpoints expect:
 * flat fields, themeColors[key] for colors, and the file in "baseImage".
 */
export function buildTemplateFormData(values, file) {
  const form = new FormData();
  ['brideName', 'groomName', 'eventTitle', 'venue', 'eventDate', 'fontStyle', 'rsvpDeadline', 'eventTime', 'mapUrl', 'message', 'animation', 'cardWidth', 'cardHeight'].forEach((key) => {
    if (values[key] !== undefined && values[key] !== null) form.append(key, values[key]);
  });
  Object.entries(values.themeColors || {}).forEach(([key, value]) => {
    if (value) form.append(`themeColors[${key}]`, value);
  });
  if (file) form.append('baseImage', file);
  if (values.layers !== undefined) form.append('layers', JSON.stringify(values.layers));
  if (values.backgroundAssetId) form.append('backgroundAssetId', values.backgroundAssetId);
  if (values.sourceTemplateId) form.append('sourceTemplateId', values.sourceTemplateId);
  if (values.shared) form.append('shared', 'true');
  if (values.kind) form.append('kind', values.kind);
  return form;
}

/** Saves a Blob as a file download in the browser. */
export function saveBlob(blob, filename) {
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
}

export const hostApi = {
  getTemplateGif: (id, format = 'gif') => data(api.get(`/host/templates/${id}/gif-download`, { params: { format }, timeout: 120000 })),
  excelStatus: () => data(api.get('/host/excel')),
  connectExcel: () => data(api.post('/host/excel')),
  disconnectExcel: () => data(api.delete('/host/excel')),
  listMedia: (params) => data(api.get('/host/media', { params })),
  hideMedia: (id) => data(api.put(`/host/media/${id}/hidden`)),
  restoreMedia: (id) => data(api.delete(`/host/media/${id}/hidden`)),
  uploadLayer: (file, kind) => data(api.post('/host/layer-media', buildTemplateFormData({ kind }, file), uploadOptions)),
  aiModels: () => data(api.get('/host/ai/models')),
  generateCard: (designPrompt, modelId) => data(api.post('/host/ai/card', { designPrompt, modelId }, { responseType: 'blob', timeout: 120000 })),
  shareAiTemplate: (image, animation) => data(api.post('/host/ai/templates', buildTemplateFormData({ animation }, image), uploadOptions)),
  downloadAiTemplate: (id) => data(api.get(`/host/ai/templates/${id}`, { responseType: 'blob', timeout: 60000 })),
  animateCard: (image, animation) => data(api.post('/host/ai/card.gif', buildTemplateFormData({ animation }, image), { responseType: 'blob', timeout: 120000 })),
  listShared: (page) => data(api.get('/host/templates/shared', { params: { page, limit: 12 } })),
  downloadDraft: (values, file, format) => downloadDraft('/host/templates/download', values, file, format),
  listTemplates: (params) => data(api.get('/host/templates', { params })),
  createTemplate: (values, file) => data(api.post('/host/templates', buildTemplateFormData(values, file))),
  updateTemplate: (id, values, file) => data(api.put(`/host/templates/${id}`, buildTemplateFormData(values, file))),
  deleteTemplate: (id) => data(api.delete(`/host/templates/${id}`)),

  listInvites: (params) => data(api.get('/host/invites', { params })),
  createInvite: (values) => data(api.post('/host/invites', values, uploadOptions)),
  updateInvite: (id, values) => data(api.put(`/host/invites/${id}`, values)),
  deleteInvite: (id) => data(api.delete(`/host/invites/${id}`)),
  regenerateCard: (id) => data(api.post(`/host/invites/${id}/regenerate-card`)),
  setLock: (id, isLocked) => data(api.patch(`/host/invites/${id}/lock`, { isLocked })),

  getSummary: () => data(api.get('/host/dashboard')),

  /** Downloads the grouped guest list as a CSV file. */
  async downloadGuestList(layout = 'families') {
    const response = await api.get('/host/export.csv', { params: { layout }, responseType: 'blob' });
    if (!response.data.type.startsWith('text/csv')) throw new Error('Unexpected guest list export format');
    const stamp = new Date().toISOString().slice(0, 10);
    saveBlob(response.data, `guest-list-${layout}-${stamp}.csv`);
  },
};

export const publicApi = {
  getInvite: (token) => data(api.get(`/invites/public/${token}`)),
  submitRsvp: (token, payload) => data(api.post(`/invites/public/${token}/rsvp`, payload)),
};
