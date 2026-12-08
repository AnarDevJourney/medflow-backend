import { NotificationTemplates } from './notification-template';

// export.events → the requester: their background export is ready / failed.
// A sync export (downloaded on the spot) notifies nobody.
export const exportNotifications: NotificationTemplates = {
  'export.completed': (event) => {
    const p = event.payload;
    if (p.mode !== 'JOB') return [];
    return [
      {
        recipientId: p.requestedBy,
        type: 'EXPORT_READY',
        title: 'Your export is ready',
        message: `${p.fileName}: ${p.rows} rows`,
        entityType: 'EXPORT',
        entityId: p.exportId,
        link: `/exports?open=${p.exportId}`,
        params: {
          resource: p.resource,
          rows: String(p.rows),
          format: p.format.toUpperCase(),
          fileName: p.fileName,
        },
      },
    ];
  },
  'export.failed': (event) => {
    const p = event.payload;
    return [
      {
        recipientId: p.requestedBy,
        type: 'EXPORT_FAILED',
        title: 'Your export failed',
        message: `${p.fileName} could not be created`,
        entityType: 'EXPORT',
        entityId: p.exportId,
        link: `/exports?open=${p.exportId}`,
        isUrgent: false,
        params: {
          resource: p.resource,
          format: p.format.toUpperCase(),
          fileName: p.fileName,
          errorCode: p.errorCode,
        },
      },
    ];
  },
};
