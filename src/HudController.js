export class HudController {
  constructor(raceConfig) {
    this.raceConfig = raceConfig;

    this.hudRoot = document.getElementById('hud-root');
    this.overlay = document.getElementById('overlay-screen');
    this.overlayTitle = document.getElementById('overlay-title');
    this.overlayDesc = document.getElementById('overlay-desc');
    this.overlayStats = document.getElementById('overlay-stats');
    this.btnStart = document.getElementById('btn-start');

    this.elLap = document.getElementById('hud-lap');
    this.elCurrentTime = document.getElementById('hud-current-time');
    this.elBestTime = document.getElementById('hud-best-time');
    this.elDelta = document.getElementById('hud-delta');
    this.elGoldTarget = document.getElementById('hud-gold-target');

    this.sectorBanner = document.getElementById('hud-sector-banner');
    this.sectorLabel = document.getElementById('hud-sector-label');
    this.sectorTime = document.getElementById('hud-sector-time');
    this.sectorTimeout = null;

    this.centerBanner = document.getElementById('hud-center-banner');
    this.centerText = document.getElementById('hud-center-text');
    this.centerSub = document.getElementById('hud-center-sub');
    this.centerTimeout = null;

    this.elSurface = document.getElementById('hud-surface');
    this.elRpmFill = document.getElementById('hud-rpm-fill');
    this.elGear = document.getElementById('hud-gear');
    this.elSpeed = document.getElementById('hud-speed');
    this.elBrakeBar = document.getElementById('hud-brake-bar');
    this.elThrottleBar = document.getElementById('hud-throttle-bar');

    this.btnCamera = document.getElementById('btn-camera');
    this.btnAudio = document.getElementById('btn-audio');
    this.btnReset = document.getElementById('btn-reset');

    this.elGoldTarget.textContent = this.formatTime(raceConfig.goldLapTimeSec);
  }

  onStartClick(cb) {
    this.btnStart.addEventListener('click', cb);
  }

  onCameraClick(cb) {
    this.btnCamera.addEventListener('click', cb);
  }

  onAudioClick(cb) {
    this.btnAudio.addEventListener('click', cb);
  }

  onResetClick(cb) {
    this.btnReset.addEventListener('click', cb);
  }

  setCameraLabel(mode) {
    this.btnCamera.textContent = `CAM: ${mode} [C]`;
  }

  setAudioLabel(enabled) {
    this.btnAudio.textContent = `AUDIO: ${enabled ? 'ON' : 'OFF'} [M]`;
  }

  showHud() {
    this.hudRoot.classList.remove('hidden');
  }

  hideOverlay() {
    this.overlay.classList.add('hidden');
  }

  showTitleOverlay() {
    this.hudRoot.classList.add('hidden');
    this.overlayStats.classList.add('hidden');
    this.overlayTitle.textContent = 'AUTODROMO SOLEIL';
    this.overlayDesc.textContent =
      '3-Lap Time Attack. Read the 200/100/50 braking boards, clip the orange apexes, and beat the Gold Trophy target.';
    this.btnStart.textContent = 'START TIME TRIAL';
    this.overlay.classList.remove('hidden');
  }

  showPauseOverlay() {
    this.overlayStats.classList.add('hidden');
    this.overlayTitle.textContent = 'SESSION PAUSED';
    this.overlayDesc.textContent = 'Press P / ESC or click Resume to continue your flying lap.';
    this.btnStart.textContent = 'RESUME SESSION';
    this.overlay.classList.remove('hidden');
  }

  showFinishOverlay({ totalTime, bestLap, goldTarget, silverTarget }) {
    this.overlayTitle.textContent = 'TIME TRIAL COMPLETE';
    this.overlayDesc.textContent = 'Session telemetry recorded. Best lap saved locally.';
    this.overlayStats.classList.remove('hidden');

    document.getElementById('stat-total').textContent = this.formatTime(totalTime);
    document.getElementById('stat-best').textContent = this.formatTime(bestLap);

    let trophy = 'BRONZE';
    if (bestLap <= goldTarget) trophy = 'GOLD';
    else if (bestLap <= silverTarget) trophy = 'SILVER';
    document.getElementById('stat-medal').textContent = trophy;

    this.btnStart.textContent = 'RACE AGAIN';
    this.overlay.classList.remove('hidden');
  }

  showCenterBanner(mainText, subText, autoHideSec = 0) {
    if (this.centerTimeout) {
      clearTimeout(this.centerTimeout);
      this.centerTimeout = null;
    }
    this.centerText.textContent = mainText;
    this.centerSub.textContent = subText;
    this.centerBanner.classList.remove('hidden');

    if (autoHideSec > 0) {
      this.centerTimeout = setTimeout(() => {
        this.centerBanner.classList.add('hidden');
      }, autoHideSec * 1000);
    }
  }

  flashSector(label, timeSec) {
    if (this.sectorTimeout) clearTimeout(this.sectorTimeout);
    this.sectorLabel.textContent = label;
    this.sectorTime.textContent = this.formatTime(timeSec);
    this.sectorBanner.classList.add('visible');

    this.sectorTimeout = setTimeout(() => {
      this.sectorBanner.classList.remove('visible');
    }, 2200);
  }

  updateTiming({ lap, totalLaps, currentLapTime, bestLapTime, deltaSec, hasBest }) {
    this.elLap.textContent = `${lap} / ${totalLaps}`;
    this.elCurrentTime.textContent = this.formatTime(currentLapTime);
    this.elBestTime.textContent = hasBest ? this.formatTime(bestLapTime) : '--:--.---';

    if (!hasBest) {
      this.elDelta.textContent = '+0.000';
      this.elDelta.className = 'value mono neutral';
    } else {
      const sign = deltaSec <= 0 ? '-' : '+';
      this.elDelta.textContent = `${sign}${Math.abs(deltaSec).toFixed(3)}`;
      this.elDelta.className = `value mono ${deltaSec <= 0 ? 'ahead' : 'behind'}`;
    }
  }

  updateTelemetry(telemetry) {
    this.elSpeed.textContent = String(telemetry.speedKmh);
    this.elGear.textContent = String(telemetry.gear);

    const rpmPct = Math.max(8, Math.min(100, telemetry.rpmNormalized * 100));
    this.elRpmFill.style.width = `${rpmPct}%`;

    const nearRedline = telemetry.rpmNormalized > 0.91;
    this.elGear.classList.toggle('redline', nearRedline);
    this.elRpmFill.classList.toggle('shift-flash', nearRedline);

    this.elThrottleBar.style.height = `${Math.round(telemetry.throttle * 100)}%`;
    this.elBrakeBar.style.height = `${Math.round(telemetry.brake * 100)}%`;
    this.elSurface.textContent = `SURFACE: ${telemetry.surface}`;
  }

  formatTime(sec) {
    if (sec === null || sec === undefined || !Number.isFinite(sec)) return '--:--.---';
    const mins = Math.floor(sec / 60);
    const remSec = sec % 60;
    const wholeSec = Math.floor(remSec);
    const ms = Math.floor((remSec - wholeSec) * 1000);
    return `${mins}:${String(wholeSec).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
  }
}
