import { ALERT_EVENT_TYPES, defaultTemplateFor } from './notification.service';

describe('NotificationService CVE_CRITICAL support', () => {
  it('includes CVE_CRITICAL in ALERT_EVENT_TYPES and provides email/webhook defaults', () => {
    expect(ALERT_EVENT_TYPES).toContain('CVE_CRITICAL');

    const emailTpl = defaultTemplateFor('CVE_CRITICAL', 'email');
    expect(emailTpl.subject).toContain('{{cveId}}');
    expect(emailTpl.body).toContain('{{score}}');
    expect(emailTpl.body).toContain('{{monitors}}');

    const webhookTpl = defaultTemplateFor('CVE_CRITICAL', 'webhook');
    const parsed = JSON.parse(webhookTpl.body);
    expect(parsed.event).toBe('vulnerability.cve_critical');
    expect(parsed.cve.id).toBe('{{cveId}}');
  });
});
