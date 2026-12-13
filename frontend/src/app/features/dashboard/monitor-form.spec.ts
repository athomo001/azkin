import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { of } from 'rxjs';
import { MonitorFormComponent } from './monitor-form';
import { IMonitor, MonitorService } from '../../core/services/monitor.service';
import { NotificationService } from '../../core/services/notification.service';
import { DebugService } from '../../core/services/debug.service';
import { LanguageService } from '../../core/services/language.service';

const saved = { id: 'm1', name: 'Web', type: 'http' } as IMonitor;

function setup(options: { activeChannels?: number; monitor?: IMonitor | null } = {}) {
  const channels = signal(
    Array.from({ length: options.activeChannels ?? 0 }, (_, i) => ({
      id: `c${i + 1}`,
      isActive: true,
    })),
  );
  const monitorService = {
    monitors: signal<IMonitor[]>([]),
    create: vi.fn((_payload: Partial<IMonitor>) => of(saved)),
    update: vi.fn((_id: string, _payload: Partial<IMonitor>) => of(saved)),
  };
  TestBed.configureTestingModule({
    providers: [
      { provide: MonitorService, useValue: monitorService },
      { provide: NotificationService, useValue: { channels } },
      { provide: DebugService, useValue: { setDebug: vi.fn() } },
      { provide: LanguageService, useValue: { t: (key: string) => key } },
    ],
  });
  const fixture = TestBed.createComponent(MonitorFormComponent);
  fixture.componentRef.setInput('monitor', options.monitor ?? null);
  const form = fixture.componentInstance;
  form.ngOnInit();
  const emitted: IMonitor[] = [];
  form.saved.subscribe((m) => emitted.push(m));
  return { form, monitorService, emitted };
}

describe('MonitorFormComponent', () => {
  it('adds https:// to an HTTP target written without a scheme', () => {
    const { form, monitorService, emitted } = setup();
    form.formModel.name = 'Web';
    form.formModel.target = 'azkin.example';
    form.onSave();

    expect(monitorService.create).toHaveBeenCalledWith(
      expect.objectContaining({ target: 'https://azkin.example' }),
    );
    expect(emitted).toEqual([saved]);
  });

  it('rejects a URL as the target of a ping monitor', () => {
    const { form, monitorService } = setup();
    form.formModel.name = 'Router';
    form.formModel.type = 'ping';
    form.formModel.target = 'http://10.0.0.1/';
    form.onSave();

    expect(form.formError()).toContain('host o IP');
    expect(monitorService.create).not.toHaveBeenCalled();
  });

  it('requires the DNS server for DNS monitors and prefills a test domain', () => {
    const { form, monitorService } = setup();
    form.formModel.name = 'DNS';
    form.formModel.type = 'dns';
    form.onTypeChange('dns');
    expect(form.formModel.target).toBe('example.com');

    form.onSave();
    expect(form.formError()).toBe('monitor.modal.dnsResolverRequired');
    expect(monitorService.create).not.toHaveBeenCalled();
  });

  it('preselects the only active channel, and asks for a choice when there are several', () => {
    expect(setup({ activeChannels: 1 }).form.formModel.notificationIds).toEqual(['c1']);

    TestBed.resetTestingModule();
    const { form, monitorService } = setup({ activeChannels: 2 });
    form.formModel.name = 'Web';
    form.formModel.target = 'https://azkin.example';
    form.onSave();
    expect(form.formError()).toBe('monitor.modal.noChannelSelected');
    expect(monitorService.create).not.toHaveBeenCalled();
  });

  it('sends only the SNMP v3 credentials when v3 is selected', () => {
    const { form, monitorService } = setup();
    Object.assign(form.formModel, {
      name: 'Switch',
      type: 'snmp',
      target: '10.0.0.2',
      snmpVersion: 'v3',
      snmpV3Username: 'monitor',
      snmpV3AuthKey: 'clave-auth',
    });
    form.onSave();

    const payload = monitorService.create.mock.calls[0][0];
    expect(payload.snmpCommunity).toBeUndefined();
    expect(payload.snmpV3Username).toBe('monitor');
  });

  it('updates instead of creating when editing', () => {
    const existing = {
      ...saved,
      target: 'https://azkin.example',
      interval: 60,
      retries: 0,
    } as IMonitor;
    const { form, monitorService } = setup({ monitor: existing });
    form.onSave();

    expect(monitorService.update).toHaveBeenCalledWith(
      'm1',
      expect.objectContaining({ name: 'Web' }),
    );
    expect(monitorService.create).not.toHaveBeenCalled();
  });

  it('turns the tag text into a clean list', () => {
    const { form } = setup();
    form.setTagsFromString(' prod, , web ,api');
    expect(form.formModel.tags).toEqual(['prod', 'web', 'api']);
  });

  it('sends skipCveAnalysis for HTTP/SNMP monitors and sends false for ping monitors (QA-078)', () => {
    const { form, monitorService } = setup();
    form.formModel.name = 'SOCRadar';
    form.formModel.type = 'http';
    form.formModel.target = 'https://socradar.io';
    form.formModel.skipCveAnalysis = true;
    form.onSave();
    expect(monitorService.create.mock.calls[0][0].skipCveAnalysis).toBe(true);

    TestBed.resetTestingModule();
    const second = setup();
    second.form.formModel.name = 'Router';
    second.form.formModel.type = 'ping';
    second.form.formModel.target = '10.0.0.1';
    second.form.formModel.skipCveAnalysis = true;
    second.form.onSave();
    expect(second.monitorService.create.mock.calls[0][0].skipCveAnalysis).toBe(false);
  });
});
