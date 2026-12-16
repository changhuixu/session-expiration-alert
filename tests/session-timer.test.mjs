import '@angular/compiler';
import { DOCUMENT } from '@angular/common';
import {
  createEnvironmentInjector,
  ElementRef,
  Injector,
  PLATFORM_ID,
  runInInjectionContext,
  SimpleChange,
} from '@angular/core';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const workspace = new URL('../', import.meta.url);
const angularConfig = JSON.parse(await readFile(new URL('angular.json', workspace), 'utf8'));
const outputPath =
  angularConfig.projects['session-expiration-alert'].architect.build.options.outputPath;
const packagePath = fileURLToPath(new URL(`${outputPath}/`, workspace));
const packageEntry = createRequire(import.meta.url).resolve(packagePath);
const {
  ConfigToken,
  SEA_INTERRUPT_SERVICE,
  SessionExpirationAlert,
  SessionTimerService,
} = await import(pathToFileURL(packageEntry).href);

function createTimer(totalMinutes, platform = 'browser') {
  const injector = createEnvironmentInjector(
    [
      { provide: ConfigToken, useValue: { totalMinutes } },
      { provide: PLATFORM_ID, useValue: platform },
      SessionTimerService,
    ],
    Injector.NULL,
  );
  return { injector, timer: injector.get(SessionTimerService) };
}

test('expiry stops the interval and a restart replaces the replayed zero', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const clearInterval = t.mock.method(globalThis, 'clearInterval');
  const { injector, timer } = createTimer(1 / 60);
  const values = [];
  const subscription = timer.remainSeconds$.subscribe((value) => values.push(value));

  timer.startTimer();
  t.mock.timers.tick(5000);
  assert.deepEqual(values, [1, 1, 0]);
  assert.equal(clearInterval.mock.callCount(), 1);

  subscription.unsubscribe();
  timer.startTimer();
  const restarted = [];
  timer.remainSeconds$.subscribe((value) => restarted.push(value));
  assert.deepEqual(restarted, [1]);
  timer.stopTimer();
  injector.destroy();
});

test('fractional seconds round up and still reach zero', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { injector, timer } = createTimer(1.5 / 60);
  const values = [];
  timer.remainSeconds$.subscribe((value) => values.push(value));
  timer.startTimer();
  t.mock.timers.tick(4000);
  assert.deepEqual(values, [2, 2, 1, 0]);
  injector.destroy();
});

test('invalid durations are rejected', () => {
  for (const duration of [0, -1, NaN, Infinity]) {
    assert.throws(() => createTimer(duration), /totalMinutes must be a positive finite duration/);
  }
});

test('server-side timers do not schedule or emit countdowns', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const setInterval = t.mock.method(globalThis, 'setInterval');
  const { injector, timer } = createTimer(1 / 60, 'server');
  const values = [];
  timer.remainSeconds$.subscribe((value) => values.push(value));
  timer.startTimer();
  t.mock.timers.tick(5000);
  assert.deepEqual(values, []);
  assert.equal(setInterval.mock.callCount(), 0);
  injector.destroy();
});

test('server-side component lifecycle does not access browser DOM', () => {
  const { injector: parent, timer } = createTimer(1, 'server');
  const injector = createEnvironmentInjector(
    [
      { provide: DOCUMENT, useValue: {} },
      { provide: ElementRef, useValue: new ElementRef(null) },
      { provide: SEA_INTERRUPT_SERVICE, useValue: {} },
      { provide: SessionTimerService, useValue: timer },
    ],
    parent,
  );
  const component = runInInjectionContext(injector, () => new SessionExpirationAlert());
  component.ngOnChanges({ startTimer: new SimpleChange(undefined, true, true) });
  component.ngOnInit();
  component.ngOnDestroy();
  injector.destroy();
  parent.destroy();
});

test('short timeouts open the alert and restarting after expiry does not expire again', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { injector: parent, timer } = createTimer(2 / 60);
  let expirations = 0;
  const injector = createEnvironmentInjector(
    [
      { provide: DOCUMENT, useValue: { body: { classList: { remove() {} } } } },
      { provide: ElementRef, useValue: new ElementRef(null) },
      { provide: SEA_INTERRUPT_SERVICE, useValue: { onExpire: () => expirations++ } },
      { provide: SessionTimerService, useValue: timer },
    ],
    parent,
  );
  const component = runInInjectionContext(injector, () => new SessionExpirationAlert());
  component.open = () => component.showModal.set(true);
  component.focusDialog = () => {};
  component.ngOnChanges({ startTimer: new SimpleChange(undefined, true, true) });
  assert.equal(component.showModal(), true);
  t.mock.timers.tick(3000);
  assert.equal(expirations, 1);
  assert.equal(component.expired(), true);

  component.ngOnChanges({ startTimer: new SimpleChange(true, false, false) });
  component.ngOnChanges({ startTimer: new SimpleChange(false, true, false) });
  assert.equal(expirations, 1);
  assert.equal(component.expired(), false);
  component.ngOnDestroy();
  injector.destroy();
  parent.destroy();
});
