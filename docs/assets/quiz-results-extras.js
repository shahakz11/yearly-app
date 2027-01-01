// Post-completion quiz extras: 9:16 Story card Canvas export, preview modal, and confetti engine.
// Loaded lazily via dynamic import() when the results screen renders or Save Story Card is clicked.

let currentStoryPreviewBlob = null;
let currentStoryPreviewFilename = 'yearly-milestone-memory-score.png';
let currentStoryPreviewShareUrl = '';
let storyPreviewTriggerEl = null;
let storyModalListenersBound = false;
let storyModalShowToast = null;
let storyModalCopyShareLink = null;
let storyModalCopyFeedbackTimer = null;
let currentIsMobile = false;
let confettiAnimationFrame = null;
let cachedStoryCardEntry = null;
let inFlightStoryCardGeneration = null;

function getStoryModalElements() {
  return {
    storyPreviewModal: document.getElementById('story-preview-modal'),
    storyPreviewModalPanel: document.getElementById('story-preview-modal-panel'),
    storyPreviewModalBadge: document.getElementById('story-preview-modal-badge'),
    storyPreviewModalDesc: document.getElementById('story-preview-modal-desc'),
    storyPreviewImage: document.getElementById('story-preview-image'),
    btnCloseStoryModal: document.getElementById('btn-close-story-modal'),
    btnStoryModalDownload: document.getElementById('btn-story-modal-download'),
    btnStoryModalCopy: document.getElementById('btn-story-modal-copy'),
    storyModalCopyLabel: document.getElementById('story-modal-copy-label'),
    storyModalCopyFallback: document.getElementById('story-modal-copy-fallback'),
    storyModalCopyFallbackInput: document.getElementById('story-modal-copy-fallback-input'),
    storyModalSafariHint: document.getElementById('story-modal-safari-hint'),
    btnStoryModalDone: document.getElementById('btn-story-modal-done'),
    btnDownloadStory: document.getElementById('btn-download-story'),
  };
}

export function drawRoundedRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

export function wrapCanvasText(ctx, text, maxWidth) {
  const words = String(text || '')
    .split(/\s+/)
    .filter(Boolean);
  const lines = [];
  let currentLine = '';

  for (const word of words) {
    const testLine = currentLine ? `${currentLine} ${word}` : word;
    if (ctx.measureText(testLine).width > maxWidth && currentLine) {
      lines.push(currentLine);
      currentLine = word;
    } else {
      currentLine = testLine;
    }
  }
  if (currentLine) lines.push(currentLine);
  return lines;
}

export async function waitForFontsReady(timeoutMs = 1500) {
  if (!document.fonts || !document.fonts.ready) {
    return;
  }
  let timeoutId = null;
  try {
    await Promise.race([
      document.fonts.ready,
      new Promise((resolve) => {
        timeoutId = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } catch (_err) {
    // Proceed with fallback fonts if font loading rejects
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }
}

export async function renderStoryCardCanvas(score, tier, incomingChallenge = null) {
  await waitForFontsReady(1500);

  const width = 1080;
  const height = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

    const fontStack =
      'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

    // Background gradient (pure Canvas primitives, zero cross-origin tainting)
    const bgGrad = ctx.createLinearGradient(0, 0, width, height);
    bgGrad.addColorStop(0, '#0f172a');
    bgGrad.addColorStop(0.55, '#1e1b4b');
    bgGrad.addColorStop(1, '#881337');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // Ambient glow circles
    const topGlow = ctx.createRadialGradient(880, 260, 40, 880, 260, 460);
    topGlow.addColorStop(0, 'rgba(244, 63, 94, 0.32)');
    topGlow.addColorStop(1, 'rgba(244, 63, 94, 0)');
    ctx.fillStyle = topGlow;
    ctx.fillRect(0, 0, width, height);

    const bottomGlow = ctx.createRadialGradient(180, 1520, 40, 180, 1520, 460);
    bottomGlow.addColorStop(0, 'rgba(99, 102, 241, 0.28)');
    bottomGlow.addColorStop(1, 'rgba(99, 102, 241, 0)');
    ctx.fillStyle = bottomGlow;
    ctx.fillRect(0, 0, width, height);

    // Inner glass card (y: 110..1810)
    const cardTop = 110;
    const cardHeight = height - 220;
    const cardBottom = cardTop + cardHeight;
    drawRoundedRect(ctx, 72, cardTop, width - 144, cardHeight, 56);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.stroke();

    // Top brand pill
    const brandPillW = 620;
    const brandPillH = 74;
    const brandPillX = (width - brandPillW) / 2;
    const brandPillY = 185;
    drawRoundedRect(ctx, brandPillX, brandPillY, brandPillW, brandPillH, 37);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fill();
    ctx.font = `700 30px ${fontStack}`;
    ctx.fillStyle = '#ffe4e6';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('YEARLY  •  MILESTONE MEMORY TEST', width / 2, brandPillY + brandPillH / 2 + 2);

    // Tier badge pill
    const badgeText = String(tier.badge || '').toUpperCase();
    ctx.font = `800 32px ${fontStack}`;
    const badgeTextW = ctx.measureText(badgeText).width;
    const badgePillW = Math.min(width - 200, Math.max(420, badgeTextW + 90));
    const badgePillH = 78;
    const badgePillX = (width - badgePillW) / 2;
    const badgePillY = 298;
    drawRoundedRect(ctx, badgePillX, badgePillY, badgePillW, badgePillH, 39);
    ctx.fillStyle = tier.color || '#f43f5e';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(badgeText, width / 2, badgePillY + badgePillH / 2 + 2);

    // Circular score gauge
    const cx = width / 2;
    const cy = 645;
    const radius = 205;
    const ringWidth = 34;

    // Track circle
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = ringWidth;
    ctx.stroke();

    // Progress arc
    if (score > 0) {
      const startAngle = -Math.PI / 2;
      const endAngle = startAngle + (Math.min(100, score) / 100) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, startAngle, endAngle);
      ctx.strokeStyle = tier.color || '#f43f5e';
      ctx.lineWidth = ringWidth;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // Score text inside gauge
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 132px ${fontStack}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${score}%`, cx, cy - 16);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = `700 30px ${fontStack}`;
    ctx.fillText('MEMORY SCORE', cx, cy + 78);

    // Diagnostic label + Tier Title (adaptive spacing for 1-3 wrapped lines)
    ctx.fillStyle = '#fda4af';
    ctx.font = `700 28px ${fontStack}`;
    ctx.fillText('DIAGNOSTIC TIER', cx, 932);

    ctx.fillStyle = '#ffffff';
    ctx.font = `800 64px ${fontStack}`;
    let titleLines = wrapCanvasText(ctx, tier.title, width - 220);
    let titleLineHeight = 76;
    if (titleLines.length >= 3) {
      ctx.font = `800 58px ${fontStack}`;
      titleLines = wrapCanvasText(ctx, tier.title, width - 210);
      titleLineHeight = 68;
    }
    let cursorY = 1006;
    let lastTitleY = cursorY;
    titleLines.slice(0, 3).forEach((line) => {
      ctx.fillText(line, cx, cursorY);
      lastTitleY = cursorY;
      cursorY += titleLineHeight;
    });

    // Tagline
    ctx.fillStyle = '#e2e8f0';
    ctx.font = `500 33px ${fontStack}`;
    const taglineLines = wrapCanvasText(ctx, tier.tagline, width - 240).slice(0, 3);
    const taglineLineHeight = 45;
    cursorY = lastTitleY + (titleLines.length >= 3 ? 62 : 68);
    let lastTaglineY = cursorY;
    taglineLines.forEach((line) => {
      ctx.fillText(line, cx, cursorY);
      lastTaglineY = cursorY;
      cursorY += taglineLineHeight;
    });

    const contentBottomY = lastTaglineY + 22;
    const ctaH = 236;
    const maxCtaBottom = cardBottom - 40; // Keep >= 40px inside inner glass card (1770)
    let ctaY = Math.max(contentBottomY + 44, 1490);

    // Optional Head-to-Head pill if friend challenge is active
    if (incomingChallenge) {
      const h2hText =
        score > incomingChallenge.score
          ? `BEAT FRIEND'S ${incomingChallenge.score}% SCORE`
          : score === incomingChallenge.score
            ? `TIED FRIEND'S ${incomingChallenge.score}% SCORE`
            : `CHALLENGED FRIEND'S ${incomingChallenge.score}% SCORE`;
      ctx.font = `700 28px ${fontStack}`;
      const h2hW = Math.min(width - 200, Math.max(720, ctx.measureText(h2hText).width + 88));
      const h2hH = 72;
      const h2hX = (width - h2hW) / 2;
      const minGapAboveH2h = 28;
      const minGapBelowH2h = 32;

      let h2hY = Math.max(contentBottomY + minGapAboveH2h, 1340);
      ctaY = Math.max(h2hY + h2hH + minGapBelowH2h, 1490);

      if (ctaY + ctaH > maxCtaBottom) {
        ctaY = maxCtaBottom - ctaH;
        h2hY = Math.max(contentBottomY + 22, ctaY - minGapBelowH2h - h2hH);
      }

      drawRoundedRect(ctx, h2hX, h2hY, h2hW, h2hH, 36);
      ctx.fillStyle = 'rgba(129, 140, 248, 0.25)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(165, 180, 252, 0.6)';
      ctx.stroke();
      ctx.fillStyle = '#e0e7ff';
      ctx.fillText(h2hText, cx, h2hY + h2hH / 2 + 2);
    } else if (ctaY + ctaH > maxCtaBottom) {
      ctaY = maxCtaBottom - ctaH;
    }

    // Bottom CTA card with yearly.click/quiz branding
    const ctaX = 128;
    const ctaW = width - 256;
    drawRoundedRect(ctx, ctaX, ctaY, ctaW, ctaH, 40);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = `700 38px ${fontStack}`;
    ctx.fillText(`Can you beat my ${score}% score?`, cx, ctaY + 70);

    // URL pill
    const urlPillW = 540;
    const urlPillH = 84;
    const urlPillX = (width - urlPillW) / 2;
    const urlPillY = ctaY + 120;
    drawRoundedRect(ctx, urlPillX, urlPillY, urlPillW, urlPillH, 42);
    ctx.fillStyle = '#e11d48';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 38px ${fontStack}`;
    ctx.fillText('yearly.click/quiz', cx, urlPillY + urlPillH / 2 + 2);

  return canvas;
}

function canvasToBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('Failed to export Story card PNG'));
      }
    }, 'image/png');
  });
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    if (typeof FileReader !== 'function') {
      reject(new Error('FileReader unavailable'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read Story card preview Data URL'));
      }
    };
    reader.onerror = () => {
      reject(reader.error || new Error('Failed to read Story card preview Data URL'));
    };
    reader.readAsDataURL(blob);
  });
}

function buildStoryCardCacheKey(score, tier, incomingChallenge = null) {
  const safeTier = tier || {};
  const challengeScore =
    incomingChallenge && incomingChallenge.score != null ? incomingChallenge.score : null;
  return JSON.stringify([
    score,
    safeTier.badge ?? null,
    safeTier.title ?? null,
    safeTier.tagline ?? null,
    safeTier.color ?? null,
    challengeScore,
  ]);
}

async function getOrCreateStoryCardAsset(score, tier, incomingChallenge = null) {
  const key = buildStoryCardCacheKey(score, tier, incomingChallenge);
  if (cachedStoryCardEntry && cachedStoryCardEntry.key === key) {
    return cachedStoryCardEntry;
  }
  if (inFlightStoryCardGeneration && inFlightStoryCardGeneration.key === key) {
    return inFlightStoryCardGeneration.promise;
  }

  // Replace any previous cache entry when the key changes so at most one entry is retained
  cachedStoryCardEntry = null;
  const filename = `yearly-milestone-memory-score-${score}.png`;

  const promise = (async () => {
    const canvas = await renderStoryCardCanvas(score, tier, incomingChallenge);
    let blob = null;
    let previewDataUrl = null;
    if (typeof canvas.toBlob === 'function') {
      blob = await canvasToBlob(canvas);
    } else if (typeof canvas.toDataURL === 'function') {
      previewDataUrl = canvas.toDataURL('image/png');
    } else {
      throw new Error('Canvas export unavailable');
    }
    const entry = {
      key,
      blob,
      previewDataUrl,
      previewDataUrlPromise: null,
      filename,
    };
    if (inFlightStoryCardGeneration && inFlightStoryCardGeneration.promise === promise) {
      cachedStoryCardEntry = entry;
    }
    return entry;
  })();

  inFlightStoryCardGeneration = { key, promise };

  try {
    return await promise;
  } finally {
    if (inFlightStoryCardGeneration && inFlightStoryCardGeneration.promise === promise) {
      inFlightStoryCardGeneration = null;
    }
  }
}

async function ensureStoryCardPreviewDataUrl(entry) {
  if (entry.previewDataUrl) {
    return entry.previewDataUrl;
  }
  if (!entry.blob) {
    throw new Error('Story card PNG unavailable');
  }
  if (!entry.previewDataUrlPromise) {
    entry.previewDataUrlPromise = blobToDataUrl(entry.blob)
      .then((dataUrl) => {
        entry.previewDataUrl = dataUrl;
        return dataUrl;
      })
      .finally(() => {
        entry.previewDataUrlPromise = null;
      });
  }
  return entry.previewDataUrlPromise;
}

export async function generateStoryCardBlob(score, tier, incomingChallenge = null) {
  const canvas = await renderStoryCardCanvas(score, tier, incomingChallenge);
  return canvasToBlob(canvas);
}

function isIosOrSocialWebView() {
  const ua = navigator.userAgent || '';
  const isSocialInApp =
    /Instagram|FBAN|FBAV|FB_IAB|FBIOS|Line\/|MicroMessenger|TikTok|BytedanceWebview|Snapchat|LinkedInApp/i.test(
      ua
    );
  const isIos =
    /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1);
  const isIosWebView = isIos && !/Safari\//i.test(ua);
  return isSocialInApp || isIosWebView;
}

function resetStoryModalCopyState() {
  if (storyModalCopyFeedbackTimer !== null) {
    clearTimeout(storyModalCopyFeedbackTimer);
    storyModalCopyFeedbackTimer = null;
  }
  const { storyModalCopyLabel, storyModalCopyFallback } = getStoryModalElements();
  if (storyModalCopyLabel) {
    storyModalCopyLabel.textContent = 'Copy Challenge Link';
  }
  if (storyModalCopyFallback) {
    storyModalCopyFallback.classList.add('hidden');
  }
}

export function openStoryPreviewModal(previewDataUrl, filename, options = {}) {
  const {
    storyPreviewModal,
    storyPreviewModalDesc,
    storyPreviewImage,
    btnCloseStoryModal,
    btnStoryModalDownload,
    btnStoryModalCopy,
    storyModalSafariHint,
    btnDownloadStory,
  } = getStoryModalElements();

  if (!storyPreviewModal || !storyPreviewImage) {
    return;
  }
  resetStoryModalCopyState();
  currentStoryPreviewBlob = options.blob || null;
  currentStoryPreviewFilename = filename;
  currentStoryPreviewShareUrl = options.shareUrl || '';
  if (typeof options.copyShareLink === 'function') {
    storyModalCopyShareLink = options.copyShareLink;
  }

  storyPreviewTriggerEl =
    document.activeElement instanceof HTMLElement ? document.activeElement : btnDownloadStory;
  storyPreviewImage.src = previewDataUrl;

  const allowDirectDownload = !currentIsMobile && !isIosOrSocialWebView();
  if (storyPreviewModalDesc) {
    storyPreviewModalDesc.textContent = allowDirectDownload
      ? 'Click Download PNG to save your card'
      : 'Press and hold the image to save to Photos';
  }
  if (btnStoryModalDownload) {
    btnStoryModalDownload.classList.toggle('hidden', !allowDirectDownload);
    btnStoryModalDownload.classList.toggle('inline-flex', allowDirectDownload);
  }
  if (btnStoryModalCopy) {
    const hasShareUrl = Boolean(currentStoryPreviewShareUrl);
    btnStoryModalCopy.classList.toggle('hidden', !hasShareUrl);
    btnStoryModalCopy.classList.toggle('inline-flex', hasShareUrl);
    btnStoryModalCopy.classList.toggle('bg-rose-600', !allowDirectDownload);
    btnStoryModalCopy.classList.toggle('hover:bg-rose-500', !allowDirectDownload);
    btnStoryModalCopy.classList.toggle('active:bg-rose-700', !allowDirectDownload);
    btnStoryModalCopy.classList.toggle('bg-slate-800', allowDirectDownload);
    btnStoryModalCopy.classList.toggle('hover:bg-slate-700', allowDirectDownload);
    btnStoryModalCopy.classList.toggle('border', allowDirectDownload);
    btnStoryModalCopy.classList.toggle('border-slate-700', allowDirectDownload);
  }
  if (storyModalSafariHint) {
    storyModalSafariHint.classList.toggle('hidden', allowDirectDownload);
  }

  storyPreviewModal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';

  if (btnCloseStoryModal && typeof btnCloseStoryModal.focus === 'function') {
    btnCloseStoryModal.focus();
  }
}

export function closeStoryPreviewModal() {
  const { storyPreviewModal, storyPreviewImage, btnDownloadStory } = getStoryModalElements();
  if (!storyPreviewModal || storyPreviewModal.classList.contains('hidden')) {
    return;
  }
  storyPreviewModal.classList.add('hidden');
  document.body.style.overflow = '';
  if (storyPreviewImage) {
    storyPreviewImage.removeAttribute('src');
  }
  resetStoryModalCopyState();
  currentStoryPreviewBlob = null;
  currentStoryPreviewShareUrl = '';

  const returnTarget = storyPreviewTriggerEl || btnDownloadStory;
  storyPreviewTriggerEl = null;
  if (returnTarget && typeof returnTarget.focus === 'function') {
    returnTarget.focus();
  }
}

function triggerBlobDownload(blob, filename) {
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
}

export function initStoryPreviewModal(showToast) {
  if (typeof showToast === 'function') {
    storyModalShowToast = showToast;
  }
  if (storyModalListenersBound) {
    return;
  }
  storyModalListenersBound = true;

  const {
    storyPreviewModal,
    storyPreviewModalPanel,
    btnCloseStoryModal,
    btnStoryModalDownload,
    btnStoryModalCopy,
    storyModalCopyLabel,
    storyModalCopyFallback,
    storyModalCopyFallbackInput,
    btnStoryModalDone,
  } = getStoryModalElements();

  if (btnCloseStoryModal) {
    btnCloseStoryModal.addEventListener('click', closeStoryPreviewModal);
  }
  if (btnStoryModalDone) {
    btnStoryModalDone.addEventListener('click', closeStoryPreviewModal);
  }
  if (btnStoryModalDownload) {
    btnStoryModalDownload.addEventListener('click', () => {
      if (!currentStoryPreviewBlob) return;
      triggerBlobDownload(currentStoryPreviewBlob, currentStoryPreviewFilename);
      if (storyModalShowToast) {
        storyModalShowToast('9:16 Story card saved! 📸');
      }
    });
  }
  if (btnStoryModalCopy) {
    btnStoryModalCopy.addEventListener('click', async () => {
      if (!currentStoryPreviewShareUrl || typeof storyModalCopyShareLink !== 'function') {
        return;
      }
      const copied = await storyModalCopyShareLink(currentStoryPreviewShareUrl, {
        fallbackContainer: storyModalCopyFallback,
        fallbackInput: storyModalCopyFallbackInput,
      });
      if (copied && storyModalCopyLabel) {
        storyModalCopyLabel.textContent = 'Link Copied!';
        if (storyModalCopyFeedbackTimer !== null) {
          clearTimeout(storyModalCopyFeedbackTimer);
        }
        storyModalCopyFeedbackTimer = setTimeout(() => {
          storyModalCopyLabel.textContent = 'Copy Challenge Link';
          storyModalCopyFeedbackTimer = null;
        }, 2000);
      }
    });
  }
  if (storyModalCopyFallbackInput) {
    storyModalCopyFallbackInput.addEventListener('click', () => {
      storyModalCopyFallbackInput.select();
    });
  }
  if (storyPreviewModal) {
    storyPreviewModal.addEventListener('click', (event) => {
      if (event.target === storyPreviewModal) {
        closeStoryPreviewModal();
      }
    });
  }
  document.addEventListener('keydown', (event) => {
    if (!storyPreviewModal || storyPreviewModal.classList.contains('hidden')) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      closeStoryPreviewModal();
      return;
    }
    if (event.key === 'Tab' && storyPreviewModalPanel) {
      const focusables = Array.from(
        storyPreviewModalPanel.querySelectorAll(
          'button:not([disabled]):not(.hidden), a[href]:not(.hidden), input:not([disabled]):not(.hidden), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.offsetParent !== null);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });
}

export async function handleDownloadStoryCard(score, tier, shareUrl, options = {}) {
  const {
    incomingChallenge = null,
    isMobile = false,
    showToast = null,
    copyShareLink = null,
  } = options;
  currentIsMobile = Boolean(isMobile);
  initStoryPreviewModal(showToast);

  try {
    const asset = await getOrCreateStoryCardAsset(score, tier, incomingChallenge);
    const { blob, filename } = asset;
    const restrictedWebView = isIosOrSocialWebView();

    // Use Web Share API file sharing when supported outside restricted social/iOS WebViews
    if (
      !restrictedWebView &&
      blob &&
      typeof File === 'function' &&
      navigator.canShare &&
      typeof navigator.share === 'function'
    ) {
      const cardFile = new File([blob], filename, { type: 'image/png' });
      let canShareFiles = false;
      try {
        canShareFiles = Boolean(navigator.canShare({ files: [cardFile] }));
      } catch (_err) {
        canShareFiles = false;
      }

      if (canShareFiles) {
        try {
          await navigator.share({
            files: [cardFile],
            title: `My Milestone Memory Score: ${score}%`,
            text: `I scored ${score}% (${tier.title}) on the Milestone Memory Quiz! Can you beat my score? ${shareUrl}`,
          });
          if (typeof showToast === 'function') {
            showToast('9:16 Story card shared! 📸');
          }
          return true;
        } catch (shareErr) {
          if (shareErr && shareErr.name === 'AbortError') {
            return false;
          }
          // Fall through to inline preview modal on non-abort share error
        }
      }
    }

    const previewDataUrl = await ensureStoryCardPreviewDataUrl(asset);
    openStoryPreviewModal(previewDataUrl, filename, {
      blob,
      shareUrl,
      copyShareLink,
    });
    return true;
  } catch (_err) {
    if (typeof showToast === 'function') {
      showToast('Could not generate Story card — try again');
    }
    return false;
  }
}

// -------------------------------------------------------------
// Lightweight Canvas Confetti Engine (Zero Dependencies)
// -------------------------------------------------------------
export function stopConfetti() {
  if (confettiAnimationFrame !== null) {
    cancelAnimationFrame(confettiAnimationFrame);
    confettiAnimationFrame = null;
  }
  const canvas = document.getElementById('confetti-canvas');
  if (canvas) {
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
}

export function triggerConfetti(isHighTier, shouldStop) {
  if (typeof shouldStop === 'function' && shouldStop()) return;
  stopConfetti();
  const canvas = document.getElementById('confetti-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const width = window.innerWidth;
  const height = window.innerHeight;
  canvas.width = width;
  canvas.height = height;

  const colors = ['#f43f5e', '#e11d48', '#4f46e5', '#10b981', '#f59e0b', '#ec4899'];
  const count = isHighTier ? 90 : 40;
  const particles = [];

  for (let i = 0; i < count; i++) {
    particles.push({
      x: width / 2,
      y: height / 2 + 50,
      w: Math.random() * 8 + 4,
      h: Math.random() * 8 + 4,
      color: colors[Math.floor(Math.random() * colors.length)],
      vx: (Math.random() - 0.5) * 18,
      vy: (Math.random() - 0.8) * 16,
      rotation: Math.random() * 360,
      rotationSpeed: (Math.random() - 0.5) * 10,
      gravity: 0.25,
      opacity: 1,
    });
  }

  const startTime = Date.now();

  function update() {
    if (typeof shouldStop === 'function' && shouldStop()) {
      stopConfetti();
      return;
    }
    ctx.clearRect(0, 0, width, height);
    let alive = 0;

    particles.forEach((p) => {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += p.gravity;
      p.vx *= 0.98;
      p.rotation += p.rotationSpeed;
      p.opacity -= 0.008;

      if (p.opacity > 0 && p.y < height) {
        alive++;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate((p.rotation * Math.PI) / 180);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = Math.max(0, p.opacity);
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
    });

    if (alive > 0 && Date.now() - startTime < 3500) {
      confettiAnimationFrame = requestAnimationFrame(update);
    } else {
      stopConfetti();
    }
  }

  update();
}
