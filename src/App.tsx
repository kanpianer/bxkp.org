import React, { useState, useMemo, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { SITES, EMBY_SECTION, OK_SECTION, FOOTER_SECTION, QUICK_NAV, CARD_LAYOUT, EMBY_CARD_LAYOUT, CardLayout, EmbySection } from '../constants';
import { Category, EmbyCategory, InfoType } from './types';
import { formatThemeRed, stripHashes } from './utils';
import InkCanvas from './components/InkCanvas';
import NightCanvas from './components/NightCanvas';
import TasselSwitch from './components/TasselSwitch';
import SecretPanel from './components/SecretPanel';

// Theme switch transition duration in milliseconds
const THEME_TRANSITION_DURATION = 800;
const EMBY_NOTICE_STORAGE_KEY = 'bxkp_emby_notice_seen';

const NORMAL_CATEGORY_TABS: Array<{ key: Category; label: string; ariaLabel: string }> = [
  { key: 'pan', label: '网盘', ariaLabel: '网盘资源分类' },
  { key: 'online', label: '在线', ariaLabel: '在线影视分类' },
  { key: 'bt', label: '磁力', ariaLabel: '磁力BT分类' },
];

const EMBY_CATEGORY_TABS: Array<{ key: EmbyCategory; label: string; ariaLabel: string }> = [
  { key: 'public', label: '公益', ariaLabel: 'Emby公益服分类' },
  { key: 'paid', label: '付费', ariaLabel: 'Emby付费服分类' },
  { key: 'airport', label: '机场', ariaLabel: 'Emby机场服分类' },
];

function getInfoTypeFromPath(pathname: string): InfoType {
  const normalized = pathname.replace(/\/+$/, '').toLowerCase();
  if (normalized === '/emby') return 'emby';
  if (normalized === '/tvbox') return 'ok';
  return null;
}

function getPathFromInfoType(type: InfoType): string {
  if (type === 'emby') return '/emby';
  if (type === 'ok') return '/tvbox';
  return '/';
}

function hasSeenEmbyNoticeInStorage(): boolean {
  try {
    return typeof window !== 'undefined' && localStorage.getItem(EMBY_NOTICE_STORAGE_KEY) === '1';
  } catch (_) {
    return false;
  }
}

export default function App() {
  const [currentCategory, setCurrentCategory] = useState<Category>('online');
  const [embyCategory, setEmbyCategory] = useState<EmbyCategory>('paid');
  const [infoType, setInfoType] = useState<InfoType>(() =>
    typeof window !== 'undefined' ? getInfoTypeFromPath(window.location.pathname) : null
  );
  const [isSecretOpen, setIsSecretOpen] = useState(false);
  const [isEmbyNoticeOpen, setIsEmbyNoticeOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return getInfoTypeFromPath(window.location.pathname) === 'emby' && !hasSeenEmbyNoticeInStorage();
  });
  const [justClosedEmbyNotice, setJustClosedEmbyNotice] = useState(false);
  const [suppressCardHover, setSuppressCardHover] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(false);

  // 网站卡片行排规格（行为竖向，排为横向）
  const [cardLayout, setCardLayout] = useState<CardLayout>(CARD_LAYOUT);
  const [embyCardLayout, setEmbyCardLayout] = useState<CardLayout>(EMBY_CARD_LAYOUT);
  const [embySection, setEmbySection] = useState<EmbySection>(EMBY_SECTION);

  const hasSeenEmbyNoticeRef = useRef<boolean>(hasSeenEmbyNoticeInStorage());
  const lastPointerTypeRef = useRef<string>('mouse');
  const closeNoticeMetaRef = useRef<{ x: number; y: number; time: number; pointerType: string }>({
    x: 0,
    y: 0,
    time: 0,
    pointerType: 'mouse',
  });

  useEffect(() => {
    const trackPointerType = (e: PointerEvent) => {
      if (e.pointerType) {
        lastPointerTypeRef.current = e.pointerType;
      }
    };
    window.addEventListener('pointerdown', trackPointerType, { capture: true, passive: true });
    return () => window.removeEventListener('pointerdown', trackPointerType, true);
  }, []);

  const checkHasSeenEmbyNotice = (): boolean => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return localStorage.getItem(EMBY_NOTICE_STORAGE_KEY) === '1';
      }
    } catch (_) {
      // fallback to in-memory ref when storage is unavailable
    }
    return hasSeenEmbyNoticeRef.current;
  };

  const markEmbyNoticeSeen = () => {
    hasSeenEmbyNoticeRef.current = true;
    try {
      localStorage.setItem(EMBY_NOTICE_STORAGE_KEY, '1');
    } catch (_) {
      // ignore storage errors
    }
  };

  const openEmbyNoticeIfFirstTime = () => {
    if (!checkHasSeenEmbyNotice()) {
      markEmbyNoticeSeen();
      setJustClosedEmbyNotice(false);
      setSuppressCardHover(false);
      setIsEmbyNoticeOpen(true);
    }
  };

  const closeEmbyNotice = (e?: React.SyntheticEvent | React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const clientX = e && 'clientX' in e && typeof e.clientX === 'number' ? e.clientX : 0;
    const clientY = e && 'clientY' in e && typeof e.clientY === 'number' ? e.clientY : 0;
    const nativePointerType =
      e && 'nativeEvent' in e && e.nativeEvent && 'pointerType' in e.nativeEvent && typeof (e.nativeEvent as PointerEvent).pointerType === 'string'
        ? (e.nativeEvent as PointerEvent).pointerType
        : '';
    closeNoticeMetaRef.current = {
      x: clientX,
      y: clientY,
      time: Date.now(),
      pointerType: nativePointerType || lastPointerTypeRef.current || 'mouse',
    };
    setSuppressCardHover(true);
    setJustClosedEmbyNotice(true);
    setIsEmbyNoticeOpen(false);
  };

  useEffect(() => {
    const fetchLatestData = () => {
      fetch(`/data/sites.json?t=${Date.now()}`)
        .then(res => res.json())
        .then(data => {
          if (data?.cardLayout) {
            setCardLayout(data.cardLayout);
          }
          if (data?.embyCardLayout) {
            setEmbyCardLayout(data.embyCardLayout);
          }
          if (data?.emby) {
            setEmbySection(data.emby);
          }
        })
        .catch(() => {});
    };
    fetchLatestData();
    window.addEventListener('focus', fetchLatestData);
    return () => window.removeEventListener('focus', fetchLatestData);
  }, []);

  const cardCols = typeof cardLayout?.cols === 'number' && cardLayout.cols > 0 ? cardLayout.cols : 4;
  const cardRows = typeof cardLayout?.rows === 'number' && cardLayout.rows >= 0 ? cardLayout.rows : 5;
  const embyCols = typeof embyCardLayout?.cols === 'number' && embyCardLayout.cols > 0 ? embyCardLayout.cols : 4;
  const embyRows = typeof embyCardLayout?.rows === 'number' && embyCardLayout.rows >= 0 ? embyCardLayout.rows : 5;
  const activeCols = infoType === 'emby' ? embyCols : cardCols;

  // 左上角快捷导航链接解析（支持逗号/换行分隔的多镜像分流）
  const quickNavConfig = FOOTER_SECTION.quickNav || QUICK_NAV;
  const quickNavUrls = useMemo(() => {
    const raw = (quickNavConfig.url || 'https://jiakuan.link/').trim();
    const list = raw.split(/[\n,，]+/).map(u => u.trim()).filter(Boolean);
    return list.length > 0 ? list : ['https://jiakuan.link/'];
  }, [quickNavConfig.url]);

  const getRandomQuickNavUrl = () => {
    if (quickNavUrls.length === 1) return quickNavUrls[0];
    const randomIndex = Math.floor(Math.random() * quickNavUrls.length);
    return quickNavUrls[randomIndex];
  };

  const [quickNavUrl, setQuickNavUrl] = useState(quickNavUrls[0] || 'https://jiakuan.link/');

  const handleQuickNavPrepare = () => {
    setQuickNavUrl(getRandomQuickNavUrl());
  };

  const handleQuickNavClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    const targetUrl = getRandomQuickNavUrl();
    setQuickNavUrl(targetUrl);
    window.open(targetUrl, '_blank', 'noopener,noreferrer');
  };

  const categoryAnchorRef = useRef<HTMLDivElement>(null);

  // Hover transition control refs
  const isDarkModeRef = useRef(isDarkMode);
  useEffect(() => {
    isDarkModeRef.current = isDarkMode;
  }, [isDarkMode]);

  const hoverCommitTimerRef = useRef<NodeJS.Timeout | null>(null);
  const hoverOriginalThemeRef = useRef<boolean | null>(null);
  const isHoverCompletedRef = useRef<boolean>(false);

  // Sync html dark class
  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  // 跟踪弹窗是否打开，避免在弹窗打开时误触发
  const isSecretOpenRef = useRef(isSecretOpen);
  useEffect(() => {
    isSecretOpenRef.current = isSecretOpen;
  }, [isSecretOpen]);

  const isEmbyNoticeOpenRef = useRef(isEmbyNoticeOpen);
  useEffect(() => {
    isEmbyNoticeOpenRef.current = isEmbyNoticeOpen;
  }, [isEmbyNoticeOpen]);

  useEffect(() => {
    if (!isEmbyNoticeOpen) return;
    markEmbyNoticeSeen();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeEmbyNotice();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isEmbyNoticeOpen]);

  // 关闭提示弹窗后抑制卡片区的穿透点击与静止鼠标误触发 hover，直到发生真实指针移动或触控结束
  useEffect(() => {
    if (!suppressCardHover) return;

    const EXIT_GUARD_MS = 260;
    let releaseTimer: ReturnType<typeof setTimeout> | null = null;

    const releaseWhenReady = () => {
      const elapsed = Date.now() - closeNoticeMetaRef.current.time;
      if (elapsed >= EXIT_GUARD_MS) {
        setSuppressCardHover(false);
      } else if (!releaseTimer) {
        releaseTimer = setTimeout(() => {
          setSuppressCardHover(false);
        }, EXIT_GUARD_MS - elapsed);
      }
    };

    // 若用户通过触屏关闭弹窗（无持续 hover 光标），在退场保护期后自动恢复卡片可点击
    if (closeNoticeMetaRef.current.pointerType === 'touch') {
      releaseWhenReady();
    }

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        releaseWhenReady();
        return;
      }
      const meta = closeNoticeMetaRef.current;
      const dist = Math.hypot(e.clientX - meta.x, e.clientY - meta.y);
      if (dist > 4) {
        releaseWhenReady();
      }
    };

    const handleTouchStart = () => {
      releaseWhenReady();
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    return () => {
      if (releaseTimer) clearTimeout(releaseTimer);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('touchstart', handleTouchStart);
    };
  }, [suppressCardHover]);

  // 在网页空白处快速连续点击5次，打开 CMS 内容管理界面 (域名/dtms/)
  useEffect(() => {
    // 快速连续点击判定参数：
    // 1. 相邻两次点击的最大允许间隔为 600ms（移动端轻触与手指抬起节奏更宽容自然）
    // 2. 连续5次点击的总耗时上限为 3000ms
    const REQUIRED_CLICKS = 5;
    const MAX_CLICK_INTERVAL = 600;
    const MAX_TOTAL_DURATION = 3000;

    let clickTimestamps: number[] = [];
    let resetTimer: ReturnType<typeof setTimeout> | null = null;
    let lastTouchEndTime = 0;
    let touchStartPos: { x: number; y: number; time: number } | null = null;

    const resetClicks = () => {
      clickTimestamps = [];
      if (resetTimer) {
        clearTimeout(resetTimer);
        resetTimer = null;
      }
    };

    // 检查元素是否属于可交互元素（如链接、按钮、输入框、标签、选项卡、卡片等）
    const isInteractive = (target: Element | null): boolean => {
      if (!target || !target.closest) return false;
      const interactiveEl = target.closest(
        'a, button, input, textarea, select, label, iframe, [role="button"], [role="tab"], .cursor-pointer'
      );
      if (interactiveEl) return true;
      try {
        if (window.getComputedStyle(target).cursor === 'pointer') return true;
      } catch (_) {
        // ignore
      }
      return false;
    };

    const registerTap = (target: Element | null) => {
      // 弹窗打开时不处理
      if (isSecretOpenRef.current || isEmbyNoticeOpenRef.current) {
        resetClicks();
        return;
      }

      // 点中可交互元素时立即重置计数
      if (isInteractive(target)) {
        resetClicks();
        return;
      }

      const now = Date.now();

      // 如果已有点击记录且距离上一次点击超过最大间隔，则重置并从当前点击重新开始
      if (clickTimestamps.length > 0) {
        const lastClickTime = clickTimestamps[clickTimestamps.length - 1];
        if (now - lastClickTime > MAX_CLICK_INTERVAL) {
          clickTimestamps = [];
        }
      }

      clickTimestamps.push(now);

      // 连续点击中清理可能触发的移动端/PC端文字选中
      if (clickTimestamps.length >= 2) {
        window.getSelection()?.removeAllRanges();
      }

      // 清除旧的重置定时器
      if (resetTimer) {
        clearTimeout(resetTimer);
        resetTimer = null;
      }

      // 如果达到要求的点击次数
      if (clickTimestamps.length >= REQUIRED_CLICKS) {
        const firstClickTime = clickTimestamps[clickTimestamps.length - REQUIRED_CLICKS];
        const totalDuration = now - firstClickTime;

        // 立即重置点击计数与状态
        resetClicks();

        // 必须在规定的总耗时上限内完成连续点击
        if (totalDuration <= MAX_TOTAL_DURATION) {
          window.getSelection()?.removeAllRanges();

          // 移动端轻微触觉震动反馈
          try {
            if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
              navigator.vibrate(50);
            }
          } catch (_) {
            // ignore
          }

          // 动态根据当前所在域名（兼容多域名/备份域名/本地开发环境）打开后台
          const origin = window.location.origin && window.location.origin !== 'null'
            ? window.location.origin
            : `${window.location.protocol}//${window.location.host}`;
          const targetUrl = `${origin}/dtms/`;

          // 判断是否为移动端环境（含触摸屏及移动浏览器识别）
          const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)
            || (window.matchMedia && window.matchMedia('(max-width: 768px)').matches)
            || ('ontouchstart' in window && navigator.maxTouchPoints > 0);

          if (isMobile) {
            // 移动端直接在当前窗口跳转，百分之百规避各大移动浏览器（iOS Safari、Chrome、微信/QQ内置浏览器等）拦截弹窗
            window.location.href = targetUrl;
          } else {
            // PC 桌面端优先在新标签页打开
            const newWin = window.open(targetUrl, '_blank');
            if (!newWin || newWin.closed || typeof newWin.closed === 'undefined') {
              // 桌面浏览器拦截弹窗时的优雅降级
              window.location.href = targetUrl;
            }
          }
        }
      } else {
        // 若在 MAX_CLICK_INTERVAL 内未发生下一次快速点击，则自动重置计数
        resetTimer = setTimeout(() => {
          resetClicks();
        }, MAX_CLICK_INTERVAL);
      }
    };

    // 移动端触摸处理：精确识别轻触空白处，杜绝滑动页面与双指缩放误触
    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length > 1) {
        resetClicks();
        touchStartPos = null;
        return;
      }
      const touch = e.touches[0];
      touchStartPos = {
        x: touch.clientX,
        y: touch.clientY,
        time: Date.now(),
      };
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (!touchStartPos) return;
      const touch = e.changedTouches[0];
      const distX = touch.clientX - touchStartPos.x;
      const distY = touch.clientY - touchStartPos.y;
      const elapsed = Date.now() - touchStartPos.time;
      const dist = Math.hypot(distX, distY);
      touchStartPos = null;

      // 允许手指接触微弱抖动（位移 < 20px 且持续时间 < 500ms 即判定为合法轻触，排除长按与滑动翻屏）
      if (dist < 20 && elapsed < 500) {
        lastTouchEndTime = Date.now();
        const rawTarget = (document.elementFromPoint ? document.elementFromPoint(touch.clientX, touch.clientY) : e.target) as Node | null;
        const target = (rawTarget instanceof Element ? rawTarget : rawTarget?.parentElement) as Element | null;
        registerTap(target);
      }
    };

    const handleTouchCancel = () => {
      touchStartPos = null;
    };

    // 桌面端鼠标点击处理
    const handleGlobalClick = (e: MouseEvent) => {
      // 仅响应鼠标左键 (button === 0)
      if (e.button !== 0) return;

      // 如果刚刚通过触摸端 touch 触发过，避免移动端合成 click 重复计数
      if (Date.now() - lastTouchEndTime < 600) {
        return;
      }

      const rawTarget = e.target as Node | null;
      const target = (rawTarget instanceof Element ? rawTarget : rawTarget?.parentElement) as Element | null;
      registerTap(target);
    };

    window.addEventListener('touchstart', handleTouchStart, { passive: true, capture: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true, capture: true });
    window.addEventListener('touchcancel', handleTouchCancel, { passive: true, capture: true });
    window.addEventListener('click', handleGlobalClick, true);

    return () => {
      window.removeEventListener('touchstart', handleTouchStart, true);
      window.removeEventListener('touchend', handleTouchEnd, true);
      window.removeEventListener('touchcancel', handleTouchCancel, true);
      window.removeEventListener('click', handleGlobalClick, true);
      resetClicks();
    };
  }, []);

  const filteredSites = useMemo(() => {
    let tag = "在线";
    if (currentCategory === "pan") tag = "网盘";
    if (currentCategory === "bt") tag = "BT";
    return SITES.filter(site => !site.isHidden && site.tags.includes(tag));
  }, [currentCategory]);

  const displayedSites = useMemo(() => {
    if (cardRows > 0) {
      return filteredSites.slice(0, cardRows * cardCols);
    }
    return filteredSites;
  }, [filteredSites, cardRows, cardCols]);

  const displayedEmbyServers = useMemo(() => {
    const list =
      embyCategory === 'public'
        ? embySection.publicServers || []
        : embyCategory === 'airport'
          ? embySection.airportServers || []
          : embySection.paidServers || [];
    if (embyRows > 0) {
      return list.slice(0, embyRows * embyCols);
    }
    return list;
  }, [embyCategory, embySection, embyRows, embyCols]);

  useEffect(() => {
    if (infoType && !(infoType === 'emby' && isEmbyNoticeOpen)) {
      const positionToCategory = () => {
        if (categoryAnchorRef.current) {
          const rect = categoryAnchorRef.current.getBoundingClientRect();
          const targetTop = Math.max(0, rect.top + window.scrollY);
          if (Math.abs(window.scrollY - targetTop) > 4) {
            window.scrollTo({
              top: targetTop,
              behavior: 'smooth'
            });
          }
        }
      };

      const timer = setTimeout(positionToCategory, 40);

      return () => {
        clearTimeout(timer);
      };
    }
  }, [infoType, isEmbyNoticeOpen]);

  const updateInfoType = (nextType: InfoType, syncHistory = true) => {
    setJustClosedEmbyNotice(false);
    setSuppressCardHover(false);
    setInfoType(nextType);
    if (syncHistory && typeof window !== 'undefined') {
      const targetPath = getPathFromInfoType(nextType);
      const currentNormalized = window.location.pathname.replace(/\/+$/, '').toLowerCase() || '/';
      if (currentNormalized !== targetPath) {
        window.history.pushState({ infoType: nextType }, '', targetPath);
      }
    }
  };

  useEffect(() => {
    const handlePopState = () => {
      const nextType = getInfoTypeFromPath(window.location.pathname);
      setJustClosedEmbyNotice(false);
      setInfoType(nextType);
      if (nextType === 'emby') {
        setEmbyCategory('paid');
        openEmbyNoticeIfFirstTime();
      } else {
        setIsEmbyNoticeOpen(false);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const toggleInfo = (type: InfoType) => {
    if (infoType === type) {
      updateInfoType(null);
      setIsEmbyNoticeOpen(false);
      return;
    }
    if (type === 'emby') {
      setEmbyCategory('paid');
      updateInfoType('emby');
      openEmbyNoticeIfFirstTime();
      return;
    }
    setIsEmbyNoticeOpen(false);
    updateInfoType(type);
  };

  // Direct theme toggle (Click)
  const handleTitleClick = () => {
    // Clear any pending hover state so click immediately commits
    if (hoverCommitTimerRef.current) {
      clearTimeout(hoverCommitTimerRef.current);
      hoverCommitTimerRef.current = null;
    }
    isHoverCompletedRef.current = true;
    hoverOriginalThemeRef.current = null;

    setIsDarkMode(prev => !prev);
  };

  // Hover enter on title: start fading to opposite theme
  const handleTitleMouseEnter = () => {
    const original = isDarkModeRef.current;
    hoverOriginalThemeRef.current = original;
    isHoverCompletedRef.current = false;

    // Start direct fade transition to the opposite theme
    setIsDarkMode(!original);

    // If hover stays for full transition duration, commit the theme permanently
    if (hoverCommitTimerRef.current) clearTimeout(hoverCommitTimerRef.current);
    hoverCommitTimerRef.current = setTimeout(() => {
      isHoverCompletedRef.current = true;
      hoverOriginalThemeRef.current = null;
    }, THEME_TRANSITION_DURATION);
  };

  // Hover leave on title: if left before transition completes, restore original theme
  const handleTitleMouseLeave = () => {
    if (!isHoverCompletedRef.current && hoverOriginalThemeRef.current !== null) {
      if (hoverCommitTimerRef.current) {
        clearTimeout(hoverCommitTimerRef.current);
        hoverCommitTimerRef.current = null;
      }
      // Revert to original theme
      setIsDarkMode(hoverOriginalThemeRef.current);
      hoverOriginalThemeRef.current = null;
    }
  };

  const isDarkActive = isDarkMode || isSecretOpen;

  const getButtonClass = (isActive: boolean, isRedText: boolean = false, isSmall: boolean = false) => 
    `${isSmall ? 'px-3 h-7 text-xs' : 'px-6 h-10 text-base'} flex items-center justify-center rounded-full font-serif font-bold transition-all duration-500 transform border cursor-pointer select-none whitespace-nowrap
    ${isActive 
      ? 'bg-cinnabar/60 backdrop-blur-md text-paper-50 shadow-md shadow-cinnabar/30 scale-105 border-cinnabar/60' 
      : isDarkActive
        ? `bg-midnight-card backdrop-blur-sm hover:bg-white/10 hover:scale-105 hover:border-cinnabar/50 border-midnight-border ${isRedText ? 'text-cinnabar-light' : 'text-gray-300 hover:text-white'}`
        : `bg-paper-100/40 backdrop-blur-sm hover:bg-paper-200/60 hover:scale-105 hover:border-cinnabar/30 border-ink-500/10 ${isRedText ? 'text-cinnabar' : 'text-ink-700 hover:text-ink-900'}`
    }`;

  // Dynamic link classes for better readability on different backgrounds
  const linkClass = isDarkActive 
    ? "text-paper-50 hover:text-cinnabar-light border-b border-transparent hover:border-cinnabar-light transition-all font-bold"
    : "text-indigo-stone hover:text-cinnabar border-b border-transparent hover:border-cinnabar transition-all font-bold";

  const footerLinkClass = `transition-colors duration-300 ${isDarkActive ? 'text-cinnabar-light hover:text-white' : 'text-cinnabar hover:text-cinnabar-hover'}`;

  const embyButtonTitle = embySection.title || EMBY_SECTION.title || 'Emby服';

  // Action Buttons Component to avoid duplication
  const ActionButtons = () => (
    <>
        <button 
            onClick={() => toggleInfo('emby')}
            className={getButtonClass(infoType === 'emby', true)}
            title={stripHashes(embyButtonTitle)}
            aria-label={stripHashes(embyButtonTitle)}
        >
            {formatThemeRed(embyButtonTitle, isDarkActive, { allowLinks: false })}
        </button>
        <button 
            onClick={() => toggleInfo('ok')}
            className={getButtonClass(infoType === 'ok', true)}
            title={stripHashes(OK_SECTION.title || 'TVBox')}
            aria-label={stripHashes(OK_SECTION.title || 'TVBox')}
        >
            {formatThemeRed(OK_SECTION.title || 'TVBox', isDarkActive, { allowLinks: false })}
        </button>
    </>
  );

  const renderCardPill = (
    url: string | undefined,
    activeLabel: string,
    activeTitle: string,
    emptyLabel: string
  ) =>
    url ? (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        title={activeTitle}
        aria-label={activeTitle}
        className={`mt-1 text-xs px-3 py-1 rounded-full border transition-colors ${
          isDarkActive
            ? 'border-cinnabar/40 text-cinnabar-light hover:bg-cinnabar hover:text-white'
            : 'border-cinnabar/20 text-cinnabar/80 hover:bg-cinnabar hover:text-white'
        }`}
      >
        {activeLabel}
      </a>
    ) : (
      <a
        href="https://md.picasoft.net/LMlgl6FTRW-bTx3GgT2txQ"
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        title="查看站点备份与提交记录"
        aria-label="查看站点备份与提交记录"
        className={`mt-1 text-xs px-3 py-1 rounded-full border transition-colors ${
          isDarkActive
            ? 'border-white/10 text-gray-400 hover:border-gray-300 hover:text-gray-200'
            : 'border-ink-300/30 text-ink-400 hover:border-ink-500 hover:text-ink-500'
        }`}
      >
        {emptyLabel}
      </a>
    );

  const renderCardShell = (
    key: string,
    title: string,
    mainUrl: string,
    bottomAction: React.ReactNode
  ) => (
    <div
      key={key}
      className={`group relative rounded-2xl border p-5 flex flex-col items-center justify-between min-h-[106px] w-full hover:-translate-y-1 transition-all duration-500 cursor-pointer ${
        isDarkActive
          ? 'bg-midnight-card backdrop-blur-md border-midnight-border hover:bg-midnight-700/80 hover:border-cinnabar/50 hover:shadow-[0_8px_20px_rgba(0,0,0,0.5)]'
          : 'bg-paper-100/75 backdrop-blur-[2px] border-ink-500/10 hover:shadow-[0_4px_12px_rgba(158,42,43,0.15)] hover:bg-paper-100/90 hover:border-cinnabar/30'
      }`}
      onClick={() => window.open(mainUrl, '_blank', 'noopener,noreferrer')}
    >
      <a
        href={mainUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        title={`访问 ${stripHashes(title)} 官网`}
        aria-label={`访问 ${stripHashes(title)} 官网`}
        className={`text-lg font-bold mb-3 group-hover:text-cinnabar transition-colors pb-0.5 border-b border-transparent group-hover:border-cinnabar/20 text-center ${
          isDarkActive ? 'text-gray-100' : 'text-ink-800'
        }`}
      >
        {formatThemeRed(title, isDarkActive)}
      </a>
      {bottomAction}
    </div>
  );

  return (
    <div className={`min-h-screen relative font-serif selection:bg-cinnabar/30 selection:text-ink-900 transition-colors duration-[800ms] ease-in-out ${isSecretOpen ? 'bg-black' : isDarkMode ? 'bg-[#080c14]' : ''}`}>
      {/* Night Sky with Moon & Stars (Rendered in background layer) */}
      <NightCanvas isDark={isDarkMode && !isSecretOpen} />

      {/* Shanshui Ink Mountain Canvas (Rendered in front of sky, naturally occluding stars behind mountain ridgeline) */}
      <InkCanvas darkMode={isDarkActive} />
      
      <TasselSwitch onToggle={() => setIsSecretOpen(prev => !prev)} isOpen={isSecretOpen} />
      <SecretPanel isOpen={isSecretOpen} onClose={() => setIsSecretOpen(false)} />

      {/* Top-Left: 快捷导航 链接（无装饰按钮，纯logo与文字，hover高亮，固定于页面左上角不随屏悬浮） */}
      <a
        href={quickNavUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={handleQuickNavClick}
        onMouseEnter={handleQuickNavPrepare}
        onFocus={handleQuickNavPrepare}
        onTouchStart={handleQuickNavPrepare}
        title={stripHashes(quickNavConfig.text || '快捷导航')}
        aria-label={stripHashes(quickNavConfig.text || '快捷导航')}
        className={`absolute top-4 left-4 sm:top-5 sm:left-6 z-30 flex items-center gap-2 font-serif text-sm font-bold select-none cursor-pointer transition-all duration-300 group ${
          isDarkActive
            ? 'text-gray-300/80 hover:text-white hover:drop-shadow-[0_0_8px_rgba(255,255,255,0.4)]'
            : 'text-ink-700/80 hover:text-cinnabar hover:drop-shadow-sm'
        }`}
      >
        {quickNavConfig.icon ? (
          <img
            src={quickNavConfig.icon}
            alt={stripHashes(quickNavConfig.text || '快捷导航')}
            width="20"
            height="20"
            className="w-5 h-5 object-contain rounded-sm opacity-85 group-hover:opacity-100 group-hover:scale-105 transition-all duration-300"
            loading="eager"
            decoding="async"
            onError={(e) => {
              (e.currentTarget as HTMLElement).style.display = 'none';
            }}
          />
        ) : null}
        <span className="tracking-wide">{formatThemeRed(quickNavConfig.text || '家宽导航', isDarkActive)}</span>
      </a>

      {/* Main Container */}
      <div className="relative z-10 w-full max-w-[1200px] mx-auto px-4 sm:px-8 py-8 md:py-10 pb-36 md:pb-6 flex flex-col items-center min-h-screen">
        
        {/* Header with Dark Mode Hover / Click toggle */}
        <header className="mt-5 md:mt-7 mb-3 text-center select-none">
          <div 
            className="inline-block cursor-pointer group relative"
            onMouseEnter={handleTitleMouseEnter}
            onMouseLeave={handleTitleMouseLeave}
            onClick={handleTitleClick}
            title="鼠标悬停或点击切换昼夜暗黑模式"
          >
            <h1 
              className={`text-4xl font-bold tracking-[0.2em] mb-3 drop-shadow-sm opacity-95 font-serif transition-all duration-[800ms] group-hover:scale-105 ${
                isDarkActive 
                  ? 'text-gray-200 group-hover:text-white drop-shadow-[0_2px_12px_rgba(255,255,255,0.15)]' 
                  : 'text-ink-900 group-hover:text-ink-800'
              }`} 
              style={{ textShadow: isDarkActive ? '0 2px 10px rgba(0,0,0,0.5)' : '2px 2px 4px rgba(0,0,0,0.05)' }}
            >
              不想看片
            </h1>
          </div>
          <h2 className={`text-base font-medium tracking-widest opacity-80 font-serif transition-colors duration-[800ms] ${
            isDarkActive ? 'text-cinnabar-light' : 'text-cinnabar'
          }`}>
            精选全球影视资源
          </h2>
        </header>

        {/* Scroll Anchor */}
        <div ref={categoryAnchorRef} className="w-full h-0 pointer-events-none" />

        {/* Category Filters - Sticky Top */}
        <nav aria-label="资源分类导航" className="sticky top-0 z-40 w-full flex justify-center py-3 pointer-events-none">
          <div 
            role="tablist"
            className="flex gap-4 flex-wrap justify-center pointer-events-auto p-2 rounded-full transition-all duration-500"
          >
            {infoType === 'emby'
              ? EMBY_CATEGORY_TABS.map((tab) => (
                  <button
                    key={tab.key}
                    role="tab"
                    aria-selected={embyCategory === tab.key}
                    aria-label={tab.ariaLabel}
                    className={getButtonClass(embyCategory === tab.key)}
                    onClick={() => setEmbyCategory(tab.key)}
                  >
                    {tab.label}
                  </button>
                ))
              : NORMAL_CATEGORY_TABS.map((tab) => (
                  <button
                    key={tab.key}
                    role="tab"
                    aria-selected={currentCategory === tab.key && !infoType}
                    aria-label={tab.ariaLabel}
                    className={getButtonClass(currentCategory === tab.key)}
                    onClick={() => { setCurrentCategory(tab.key); updateInfoType(null); }}
                  >
                    {tab.label}
                  </button>
                ))}
          </div>
        </nav>

        {/* Content Area */}
        <main className="w-[95%] min-h-[150px] relative transition-all duration-500 ease-out mt-3">
          <AnimatePresence mode="wait">
            {infoType === 'emby' && isEmbyNoticeOpen ? (
              <motion.div
                key="emby-notice-placeholder"
                initial={false}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: { duration: 0.04 } }}
                className="min-h-[260px] w-full"
                aria-hidden="true"
              />
            ) : infoType === 'ok' ? (
              /* TVBox Info Panel View */
              <motion.div
                key="tvbox-panel"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, transition: { duration: 0.1, ease: 'easeOut' } }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                className={`w-full max-w-4xl mx-auto rounded-3xl p-8 border backdrop-blur-md shadow-[0_8px_30px_rgba(0,0,0,0.05)] transition-colors duration-700 ${
                  isDarkActive 
                    ? 'bg-midnight-800/85 border-white/10 text-gray-200' 
                    : 'bg-paper-50/80 border-ink-200/10 text-ink-800'
                }`}
              >
                <div className="space-y-4">
                    <h3 className="text-2xl font-bold text-cinnabar-light text-center mb-6 border-b border-paper-300/30 pb-2">{formatThemeRed(OK_SECTION.title || 'TVBox', isDarkActive, { allowLinks: false })}</h3>
                    <p className="leading-relaxed">
                      {formatThemeRed(OK_SECTION.description, isDarkActive)}
                    </p>
                    <ul className={`list-disc pl-6 space-y-2 ${isDarkActive ? 'text-gray-300' : 'text-ink-700'}`}>
                        {OK_SECTION.resources.map(res => (
                          <li key={res.name}>
                            <a href={res.url} target="_blank" rel="noopener noreferrer" className={`hover:text-cinnabar underline ${isDarkActive ? 'text-cinnabar-light' : 'text-indigo-stone'}`}>{formatThemeRed(res.name, isDarkActive, { allowLinks: false })}</a>
                          </li>
                        ))}
                    </ul>
                     <p className={`text-sm mt-4 italic border-t pt-4 leading-relaxed ${isDarkActive ? 'border-white/10 text-gray-400' : 'border-paper-300 text-ink-500'}`}>
                        {formatThemeRed(OK_SECTION.notice, isDarkActive)}
                    </p>
                </div>
              </motion.div>
            ) : (
              /* Grid View - 网站卡片行排规格响应式布局（尺寸恒定不变） */
              <motion.div
                key={infoType === 'emby' ? 'emby-grid' : 'sites-grid'}
                initial={{ opacity: 0, y: justClosedEmbyNotice ? -14 : -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, transition: { duration: 0.1, ease: 'easeOut' } }}
                transition={{
                  duration: justClosedEmbyNotice ? 0.65 : 0.18,
                  ease: [0.22, 1, 0.36, 1]
                }}
                onAnimationComplete={() => {
                  if (justClosedEmbyNotice) setJustClosedEmbyNotice(false);
                }}
                className={`site-cards-grid ${suppressCardHover ? 'pointer-events-none' : ''}`}
                style={{
                  '--desktop-cols': activeCols,
                  '--tablet-cols': Math.min(activeCols, 3),
                  '--mobile-cols': Math.min(activeCols, 2),
                } as React.CSSProperties}
              >
                {infoType === 'emby'
                  ? displayedEmbyServers.map((server, idx) =>
                      renderCardShell(
                        `emby-${embyCategory}-${server.name}-${idx}`,
                        server.name,
                        server.url,
                        renderCardPill(
                          server.tg_url,
                          '电报地址',
                          `${stripHashes(server.name)} 电报地址`,
                          '没有地址'
                        )
                      )
                    )
                  : displayedSites.map((site) =>
                      renderCardShell(
                        site.name,
                        site.name,
                        site.main_url,
                        renderCardPill(
                          site.backup_url,
                          '备份网址',
                          `${stripHashes(site.name)} 备用地址`,
                          '没有备份'
                        )
                      )
                    )}
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        {/* Page Bottom Notes & Footer */}
        <footer className="mt-4 w-full flex flex-col items-center gap-4">
            <div className={`text-sm leading-relaxed max-w-2xl mx-auto p-4 text-center transition-colors duration-[800ms] ${isDarkActive ? 'text-paper-200' : 'text-black/90'}`}>
               {FOOTER_SECTION.backupSites && FOOTER_SECTION.backupSites.length > 0 && (
                 <p className="mb-2">
                   本站网址：
                   {FOOTER_SECTION.backupSites.map((bSite, idx) => (
                     <React.Fragment key={bSite.name}>
                       {idx > 0 && '、'}
                       <a href={bSite.url} target="_blank" rel="noopener noreferrer" className={linkClass}>{formatThemeRed(bSite.name, isDarkActive)}</a>
                     </React.Fragment>
                   ))}
                 </p>
               )}
               {FOOTER_SECTION.relatedSites ? (
                 FOOTER_SECTION.relatedSites.length > 0 && (
                   <p className="mb-2">
                     {FOOTER_SECTION.relatedSites.map((item, idx) => (
                       <React.Fragment key={`${item.name}-${item.url}-${idx}`}>
                         {idx > 0 && '、'}
                         {item.name && item.name.trim() ? (
                           <span>{formatThemeRed(item.name.trim(), isDarkActive)}{item.name.trim().endsWith(':') || item.name.trim().endsWith('：') ? ' ' : ': '}</span>
                         ) : null}
                         <a 
                           href={item.url} 
                           target="_blank" 
                           rel="noopener noreferrer" 
                           className={linkClass}
                         >
                           {formatThemeRed(item.displayText || item.url.replace(/^https?:\/\//, '').replace(/\/$/, ''), isDarkActive)}
                         </a>
                       </React.Fragment>
                     ))}
                   </p>
                 )
               ) : (
                 <p className="mb-2">
                   <a href="https://bxfq.sld.tw/" target="_blank" rel="noopener noreferrer" className={linkClass}>不想翻墙</a>
                   <span>、</span>
                   <a href="https://bxks.sld.tw/" target="_blank" rel="noopener noreferrer" className={linkClass}>不想看书</a>
                 </p>
               )}
               {FOOTER_SECTION.promoLinks && FOOTER_SECTION.promoLinks.map(p => (
                 <p key={p.title}>
                   <a href={p.url} target="_blank" rel="noopener noreferrer" className={footerLinkClass}>{formatThemeRed(p.title, isDarkActive)}</a>{p.description ? `：${formatThemeRed(p.description, isDarkActive)}` : ''}
                 </p>
               ))}
            </div>

            {/* Bottom Row: Buttons & Links aligned tightly */}
            <div className="w-full flex items-center justify-center gap-3 relative px-2 md:px-0">
                {/* Left Button (Desktop/Tablet) */}
                <div className="hidden md:block">
                    <button 
                        onClick={() => toggleInfo('emby')}
                        className={getButtonClass(infoType === 'emby', true, true)}
                        title={stripHashes(embyButtonTitle)}
                        aria-label={stripHashes(embyButtonTitle)}
                    >
                        {formatThemeRed(embyButtonTitle, isDarkActive, { allowLinks: false })}
                    </button>
                </div>

                {/* Center Links */}
                <div className={`flex justify-center items-center text-xs tracking-widest gap-6 font-serif transition-colors duration-[800ms] ${isDarkActive ? 'text-cinnabar-light' : 'text-cinnabar'}`}>
                    <span className="flex items-center gap-1">
                        {formatThemeRed(FOOTER_SECTION.bottomText || 'Made with ❤', isDarkActive, { allowLinks: false })}
                    </span>
                    {FOOTER_SECTION.githubUrl && (
                      <a href={FOOTER_SECTION.githubUrl} target="_blank" rel="noopener noreferrer" className={footerLinkClass}>Github</a>
                    )}
                </div>

                {/* Right Button (Desktop/Tablet) */}
                <div className="hidden md:block">
                    <button 
                        onClick={() => toggleInfo('ok')}
                        className={getButtonClass(infoType === 'ok', true, true)}
                        title={stripHashes(OK_SECTION.title || 'TVBox')}
                        aria-label={stripHashes(OK_SECTION.title || 'TVBox')}
                    >
                        {formatThemeRed(OK_SECTION.title || 'TVBox', isDarkActive, { allowLinks: false })}
                    </button>
                </div>
            </div>
        </footer>

      </div>

      {/* Mobile Fixed Buttons (Floating) - Hidden on tablet/desktop */}
      <div className="md:hidden fixed bottom-3 left-0 w-full z-30 flex justify-center py-2 pointer-events-none">
        <div className="flex justify-center items-center gap-6 pointer-events-auto px-2">
            <ActionButtons />
        </div>
      </div>

      {/* 首次点击 Emby服 或首次打开 /emby 提示弹窗 */}
      <AnimatePresence>
        {isEmbyNoticeOpen && (
          <motion.div
            initial={false}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm"
            onClick={closeEmbyNotice}
            role="dialog"
            aria-modal="true"
            aria-labelledby="emby-notice-modal-title"
          >
            <motion.div
              initial={false}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className={`relative w-full max-w-lg rounded-3xl border p-6 sm:p-8 shadow-2xl transition-colors duration-300 bg-paper-texture ${
                isDarkActive
                  ? 'bg-[#080c14] border-white/15 text-gray-200'
                  : 'bg-paper-100 border-ink-500/15 text-ink-800'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={(e) => closeEmbyNotice(e)}
                aria-label="关闭提示"
                className={`absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-colors cursor-pointer ${
                  isDarkActive
                    ? 'text-gray-400 hover:text-white hover:bg-white/10'
                    : 'text-ink-500 hover:text-ink-900 hover:bg-ink-500/10'
                }`}
              >
                ✕
              </button>

              <h3
                id="emby-notice-modal-title"
                className={`text-xl font-bold text-center mb-4 pb-3 border-b ${
                  isDarkActive ? 'text-cinnabar-light border-white/10' : 'text-cinnabar border-ink-500/10'
                }`}
              >
                {formatThemeRed(embyButtonTitle, isDarkActive, { allowLinks: false })} 说明
              </h3>

              <div className="space-y-3 text-sm sm:text-base leading-relaxed">
                <p>
                  {formatThemeRed(
                    embySection.description || '没有各种广告和高画质是 Emby服/Jellyfin 服的特点，它们大致分为以下3类：',
                    isDarkActive
                  )}
                </p>
                <ul className={`space-y-2 ${isDarkActive ? 'text-gray-300' : 'text-ink-700'}`}>
                  <li>
                    <span className={`font-bold ${isDarkActive ? 'text-white' : 'text-ink-900'}`}>
                      {formatThemeRed(embySection.publicLabel || '公益服', isDarkActive, { allowLinks: false })}：
                    </span>
                    {formatThemeRed(embySection.publicDesc ?? '无需付费，但可能有一定入服门槛。', isDarkActive)}
                  </li>
                  <li>
                    <span className={`font-bold ${isDarkActive ? 'text-white' : 'text-ink-900'}`}>
                      {formatThemeRed(embySection.paidLabel || '付费服', isDarkActive, { allowLinks: false })}：
                    </span>
                    {formatThemeRed(embySection.paidDesc ?? '需要付费，但服务会相对比较稳定。', isDarkActive)}
                  </li>
                  <li>
                    <span className={`font-bold ${isDarkActive ? 'text-white' : 'text-ink-900'}`}>
                      {formatThemeRed(embySection.airportLabel || '机场服', isDarkActive, { allowLinks: false })}：
                    </span>
                    {formatThemeRed(embySection.airportDesc ?? '需要付费，你购买的机场附赠的服务。', isDarkActive)}
                  </li>
                </ul>
                <p
                  className={`pt-3 mt-2 border-t font-medium ${
                    isDarkActive ? 'border-white/10 text-cinnabar-light' : 'border-ink-500/10 text-cinnabar'
                  }`}
                >
                  {formatThemeRed(
                    embySection.notice || '注意：Emby服和机场类似，优先月付，跑路无门。',
                    isDarkActive
                  )}
                </p>
              </div>

              <div className="mt-6 flex justify-center">
                <button
                  type="button"
                  onClick={(e) => closeEmbyNotice(e)}
                  className="px-8 h-10 rounded-full font-serif font-bold text-sm bg-cinnabar/80 hover:bg-cinnabar text-paper-50 shadow-md shadow-cinnabar/25 transition-all duration-300 hover:scale-105 cursor-pointer"
                >
                  我知道了
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      
      <style>{`
        @keyframes fadeInUp {
            from { opacity: 0; transform: translateY(20px); }
            to { opacity: 1; transform: translateY(0); }
        }
        @keyframes fadeIn {
            from { opacity: 0; }
            to { opacity: 1; }
        }
        .animate-fade-in-up { animation: fadeInUp 0.8s ease-out forwards; }
        .animate-fade-in { animation: fadeIn 0.8s ease-out forwards; }
        .theme-red-text {
          color: #9e2a2b;
          transition: color 0.5s ease;
        }
        .dark .theme-red-text {
          color: #e6b0aa;
        }
      `}</style>
    </div>
  );
}
