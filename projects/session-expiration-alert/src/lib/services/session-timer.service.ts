import { isPlatformBrowser } from '@angular/common';
import { inject, Injectable, PLATFORM_ID } from '@angular/core';
import { interval, ReplaySubject, Subscription } from 'rxjs';
import { ConfigToken } from './session-expiration-config';

@Injectable({ providedIn: 'root' })
export class SessionTimerService {
  private readonly config = inject(ConfigToken);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly _timeoutSeconds = this.getTimeoutSeconds();
  private timerSubscription?: Subscription;
  private readonly _remainSeconds = new ReplaySubject<number>(1);
  /**
   * Observable to get session remaining time (in seconds).
   *
   * Subscribers need to unsubscribe to it before hosting element is destroyed.
   *
   * @memberof SessionTimerService
   */
  readonly remainSeconds$ = this._remainSeconds.asObservable();

  startTimer() {
    this.stopTimer();
    if (!this.isBrowser) {
      return;
    }

    this.timerSubscription = interval(1000).subscribe((n) => {
      const remaining = this._timeoutSeconds - n;
      if (remaining === 0) {
        this.stopTimer();
      }
      this._remainSeconds.next(remaining);
    });
    this._remainSeconds.next(this._timeoutSeconds);
  }

  stopTimer() {
    this.timerSubscription?.unsubscribe();
  }

  resetTimer() {
    this.startTimer();
  }

  private getTimeoutSeconds(): number {
    const seconds = this.config.totalMinutes * 60;
    if (!Number.isFinite(seconds) || seconds <= 0 || !Number.isSafeInteger(Math.ceil(seconds))) {
      throw new RangeError('Session expiration totalMinutes must be a positive finite duration.');
    }
    return Math.ceil(seconds);
  }
}
