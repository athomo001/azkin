import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CdnVulnWarningComponent } from './cdn-vuln-warning';
import { LanguageService } from '../../core/services/language.service';

describe('CdnVulnWarningComponent', () => {
  function setup() {
    localStorage.removeItem('azkin-lang');
    TestBed.configureTestingModule({
      providers: [provideRouter([]), LanguageService],
    });
    const fixture = TestBed.createComponent(CdnVulnWarningComponent);
    return { fixture, component: fixture.componentInstance };
  }

  it('muestra la advertencia general cuando no hay proveedor específico', () => {
    const { fixture } = setup();
    fixture.componentRef.setInput('edgeSitesCount', 2);
    fixture.componentRef.setInput('edgeProviders', ['Akamai', 'Cloudflare']);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('CDN o proxy');
    expect(text).toContain('2 sitio(s) tras CDN/WAF');
    expect(text).toContain('Akamai, Cloudflare');
  });

  it('muestra el aviso específico del CDN cuando se detecta un proveedor', () => {
    const { fixture } = setup();
    fixture.componentRef.setInput('provider', 'Akamai');
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Sitio detrás de Akamai');
    expect(text).toContain('no aparecerán automáticamente');
  });

  it('muestra instrucciones de bloqueo WAF para Akamai o Cloudflare', () => {
    const { fixture } = setup();
    fixture.componentRef.setInput('provider', 'Cloudflare (WAF)');
    fixture.componentRef.setInput('wafBlocked', true);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Cloudflare (WAF) detectado — bloqueó la lectura');
    expect(text).toContain('Custom rules');
  });
});
