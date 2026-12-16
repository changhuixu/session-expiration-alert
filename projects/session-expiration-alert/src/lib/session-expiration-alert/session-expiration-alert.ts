import { AsyncPipe, DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  Injector,
  input,
  OnChanges,
  OnDestroy,
  OnInit,
  PLATFORM_ID,
  signal,
  SimpleChanges,
  viewChild,
} from '@angular/core';
import { Subscription } from 'rxjs';
import { SEA_INTERRUPT_SERVICE } from '../services/session-interrupt.service';
import { SessionTimerService } from '../services/session-timer.service';

@Component({
  selector: 'session-expiration-alert',
  templateUrl: './session-expiration-alert.html',
  styleUrls: ['./session-expiration-alert.css', './btn.css'],
  imports: [AsyncPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SessionExpirationAlert implements OnInit, OnChanges, OnDestroy {
  /**
   * Should start the timer or not. Usually, you can set it to true if a user is authenticated.
   */
  readonly startTimer = input(true);

  /**
   * Count down seconds.
   */
  readonly alertAt = input(60);

  readonly showModal = signal(false);
  readonly expired = signal(false);
  private sessionTimerSubscription?: Subscription;
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly sessionInterrupter = inject(SEA_INTERRUPT_SERVICE);
  public readonly sessionTimer = inject(SessionTimerService);

  ngOnInit() {
    if (this.isBrowser && !this.sessionTimerSubscription && this.startTimer()) {
      this.trackSessionTime();
    }
  }
  ngOnChanges(changes: SimpleChanges<{ startTimer: boolean; alertAt: number }>): void {
    if (changes.alertAt && (!Number.isFinite(this.alertAt()) || this.alertAt() < 0)) {
      throw new RangeError('Session expiration alertAt must be a non-negative finite number.');
    }
    if (changes.startTimer) {
      this.cleanUp();
      this.close();
      if (this.isBrowser && changes.startTimer.currentValue) {
        this.trackSessionTime();
      }
    }
  }

  private trackSessionTime() {
    this.sessionTimer.startTimer();
    this.expired.set(false);
    this.sessionTimerSubscription = this.sessionTimer.remainSeconds$.subscribe((t) => {
      if (t <= this.alertAt() && !this.showModal()) {
        this.open();
      }
      if (t === 0) {
        this.expired.set(true);
        this.focusDialog();
        this.cleanUp();
        this.sessionInterrupter.onExpire();
      }
    });
  }
  continue() {
    this.sessionInterrupter.continueSession();
    this.sessionTimer.resetTimer();
    this.close();
  }
  logout() {
    this.sessionTimer.stopTimer();
    this.close();
    this.sessionInterrupter.stopSession();
  }

  open(): void {
    if (!this.isBrowser || this.showModal()) {
      return;
    }
    this.showModal.set(true);
    afterNextRender(() => {
      if (this.showModal()) {
        const dialog = this.dialog()?.nativeElement;
        if (!dialog) {
          throw new Error('Session expiration dialog was not rendered.');
        }
        dialog.showModal();
      }
    }, { injector: this.injector });
  }

  close(): void {
    if (!this.isBrowser || !this.showModal()) {
      return;
    }
    this.showModal.set(false);
    const dialog = this.dialog()?.nativeElement;
    if (dialog?.open) {
      dialog.close();
    }
  }

  cleanUp() {
    this.sessionTimer.stopTimer();
    this.sessionTimerSubscription?.unsubscribe();
  }
  reload() {
    this.close();
    this.document.defaultView?.location.reload();
  }

  ngOnDestroy(): void {
    this.close();
    this.cleanUp();
  }

  private focusDialog(): void {
    if (!this.isBrowser) {
      return;
    }
    afterNextRender(() => {
      if (this.showModal()) {
        this.dialog()?.nativeElement.querySelector<HTMLElement>('button')?.focus();
      }
    }, { injector: this.injector });
  }
}
