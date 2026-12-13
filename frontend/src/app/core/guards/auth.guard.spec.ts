import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot } from '@angular/router';
import { Observable, firstValueFrom, isObservable } from 'rxjs';
import { adminGuard, authGuard, unauthGuard } from './auth.guard';
import { AuthService } from '../services/auth.service';

const run = (guard: typeof authGuard) =>
  TestBed.runInInjectionContext(() =>
    guard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot),
  );

describe('route guards', () => {
  let auth: AuthService;
  let http: HttpTestingController;
  const navigate = vi.fn();

  beforeEach(() => {
    navigate.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        { provide: Router, useValue: { navigate } },
      ],
    });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('authGuard lets an existing session through without calling the server', () => {
    auth.adoptSession({ accessToken: 't', user: { userId: 'u', role: 'viewer' } });
    expect(run(authGuard)).toBe(true);
  });

  it('authGuard restores the session from the refresh cookie after a reload', async () => {
    const result = run(authGuard) as Observable<boolean>;
    expect(isObservable(result)).toBe(true);
    const done = firstValueFrom(result);
    http
      .expectOne('/api/v1/auth/refresh')
      .flush({ accessToken: 't', user: { userId: 'u', role: 'viewer' } });
    expect(await done).toBe(true);
  });

  it('authGuard sends to /login when there is no session to restore', async () => {
    const done = firstValueFrom(run(authGuard) as Observable<boolean>);
    http.expectOne('/api/v1/auth/refresh').flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(await done).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/login']);
  });

  it('adminGuard keeps viewers out of admin pages', () => {
    auth.adoptSession({ accessToken: 't', user: { userId: 'u', role: 'viewer' } });
    expect(run(adminGuard)).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/dashboard']);

    auth.adoptSession({ accessToken: 't', user: { userId: 'a', role: 'admin' } });
    expect(run(adminGuard)).toBe(true);
  });

  it('unauthGuard sends signed-in users to the dashboard', () => {
    expect(run(unauthGuard)).toBe(true);
    auth.adoptSession({ accessToken: 't', user: { userId: 'u', role: 'viewer' } });
    expect(run(unauthGuard)).toBe(false);
  });
});
