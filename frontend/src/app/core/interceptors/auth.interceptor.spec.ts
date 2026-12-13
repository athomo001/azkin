import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from '../services/auth.service';

describe('authInterceptor', () => {
  let client: HttpClient;
  let http: HttpTestingController;
  let auth: AuthService;
  const navigate = vi.fn();

  beforeEach(() => {
    navigate.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr(), withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: Router, useValue: { navigate } },
      ],
    });
    client = TestBed.inject(HttpClient);
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
  });

  afterEach(() => http.verify());

  it('adds the bearer token when there is a session', () => {
    auth.adoptSession({ accessToken: 'tok-1', user: { userId: 'u1', role: 'admin' } });
    client.get('/api/v1/monitors').subscribe();

    expect(http.expectOne('/api/v1/monitors').request.headers.get('Authorization')).toBe(
      'Bearer tok-1',
    );
  });

  it('sends no Authorization header without a session', () => {
    client.get('/api/v1/monitors').subscribe();
    expect(http.expectOne('/api/v1/monitors').request.headers.has('Authorization')).toBe(false);
  });

  it('refreshes once on 401 and retries with the new token', () => {
    auth.adoptSession({ accessToken: 'old', user: { userId: 'u1', role: 'admin' } });
    let body: unknown;
    client.get('/api/v1/monitors').subscribe((b) => (body = b));

    http.expectOne('/api/v1/monitors').flush({}, { status: 401, statusText: 'Unauthorized' });
    http
      .expectOne('/api/v1/auth/refresh')
      .flush({ accessToken: 'new', user: { userId: 'u1', role: 'admin' } });
    const retry = http.expectOne('/api/v1/monitors');
    expect(retry.request.headers.get('Authorization')).toBe('Bearer new');
    retry.flush([{ id: 'm1' }]);

    expect(body).toEqual([{ id: 'm1' }]);
  });

  it('goes to /login when the refresh fails', () => {
    let failed = false;
    client.get('/api/v1/monitors').subscribe({ error: () => (failed = true) });

    http.expectOne('/api/v1/monitors').flush({}, { status: 401, statusText: 'Unauthorized' });
    http.expectOne('/api/v1/auth/refresh').flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(failed).toBe(true);
    expect(navigate).toHaveBeenCalledWith(['/login']);
  });

  it('does not try to refresh after a failed login', () => {
    let status = 0;
    client.post('/api/v1/auth/login', {}).subscribe({ error: (e) => (status = e.status) });
    http.expectOne('/api/v1/auth/login').flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(status).toBe(401);
    http.expectNone('/api/v1/auth/refresh');
  });
});
