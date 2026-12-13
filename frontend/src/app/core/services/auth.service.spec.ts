import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService, AuthResponse } from './auth.service';

const adminSession: AuthResponse = { accessToken: 'tok-1', user: { userId: 'u1', role: 'admin' } };
const viewerSession: AuthResponse = {
  accessToken: 'tok-2',
  user: { userId: 'u2', role: 'viewer', permissions: ['group:Netics'] },
};

describe('AuthService', () => {
  let auth: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('keeps the access token in memory only after login', () => {
    auth.login('admin', 'secret').subscribe();
    http.expectOne('/api/v1/auth/login').flush(adminSession);

    expect(auth.getAccessToken()).toBe('tok-1');
    expect(auth.isAuthenticated()).toBe(true);
    expect(auth.isAdmin()).toBe(true);
    expect(localStorage.length).toBe(0);
  });

  it('shares one refresh request between concurrent callers', () => {
    const results: string[] = [];
    auth.refresh().subscribe((r) => results.push(r.accessToken!));
    auth.refresh().subscribe((r) => results.push(r.accessToken!));

    http.expectOne('/api/v1/auth/refresh').flush(viewerSession);

    expect(results).toEqual(['tok-2', 'tok-2']);
    auth.refresh().subscribe();
    http.expectOne('/api/v1/auth/refresh').flush(viewerSession);
  });

  it('clears the session when refresh fails', () => {
    auth.adoptSession(adminSession);
    let failed = false;
    auth.refresh().subscribe({ error: () => (failed = true) });
    http.expectOne('/api/v1/auth/refresh').flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(failed).toBe(true);
    expect(auth.isAuthenticated()).toBe(false);
    expect(auth.getAccessToken()).toBeNull();
  });

  it('clears the local session on logout even if the server call fails', () => {
    auth.adoptSession(adminSession);
    auth.logout().subscribe();
    http.expectOne('/api/v1/auth/logout').flush({}, { status: 500, statusText: 'Error' });

    expect(auth.isAuthenticated()).toBe(false);
  });

  it('checks viewer permissions and lets admins through', () => {
    auth.adoptSession(viewerSession);
    expect(auth.hasPermission('group:Netics')).toBe(true);
    expect(auth.hasPermission('group:Otro')).toBe(false);

    auth.adoptSession(adminSession);
    expect(auth.hasPermission('group:Otro')).toBe(true);
  });
});
