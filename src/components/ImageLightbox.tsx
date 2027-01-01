import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ChevronLeft, ChevronRight, Minus, Plus, X } from 'lucide-react';
import { cn } from '@/src/lib/utils';

interface ImageLightboxProps {
  images: string[];
  activeImage: number;
  alt: string;
  onChangeImage: (idx: number) => void;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
}

const MIN_SCALE = 1;
const MAX_SCALE = 4;

const clamp = (val: number, min: number, max: number) => Math.max(min, Math.min(max, val));

const getTouchDistance = (t1: React.Touch, t2: React.Touch) =>
  Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

export const ImageLightbox: React.FC<ImageLightboxProps> = ({
  images,
  activeImage,
  alt,
  onChangeImage,
  onNext,
  onPrev,
  onClose,
}) => {
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [swipeX, setSwipeX] = useState(0);
  const [isDraggingMouse, setIsDraggingMouse] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef<{
    mode: 'none' | 'pinch' | 'pan' | 'swipe';
    startDist: number;
    startScale: number;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    moved: boolean;
  }>({
    mode: 'none',
    startDist: 0,
    startScale: 1,
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
    moved: false,
  });
  const lastTapRef = useRef<number>(0);

  useEffect(() => {
    setScale(1);
    setPan({ x: 0, y: 0 });
    setSwipeX(0);
  }, [activeImage]);

  const clampPan = (x: number, y: number, nextScale: number) => {
    if (nextScale <= 1) return { x: 0, y: 0 };
    const rect = containerRef.current?.getBoundingClientRect();
    const maxX = ((rect?.width ?? window.innerWidth) * (nextScale - 1)) / 2;
    const maxY = ((rect?.height ?? window.innerHeight) * (nextScale - 1)) / 2;
    return {
      x: clamp(x, -maxX, maxX),
      y: clamp(y, -maxY, maxY),
    };
  };

  const setZoom = (targetScale: number) => {
    const next = clamp(Math.round(targetScale * 100) / 100, MIN_SCALE, MAX_SCALE);
    setScale(next);
    setPan((prev) => clampPan(prev.x, prev.y, next));
  };

  const toggleDoubleTapZoom = () => {
    if (scale > 1.1) {
      setScale(1);
      setPan({ x: 0, y: 0 });
    } else {
      setScale(2.5);
      setPan({ x: 0, y: 0 });
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      gestureRef.current = {
        mode: 'pinch',
        startDist: getTouchDistance(e.touches[0], e.touches[1]),
        startScale: scale,
        startX: 0,
        startY: 0,
        startPanX: pan.x,
        startPanY: pan.y,
        moved: true,
      };
      setSwipeX(0);
      return;
    }

    if (e.touches.length === 1) {
      const t = e.touches[0];
      gestureRef.current = {
        mode: scale > 1.05 ? 'pan' : 'swipe',
        startDist: 0,
        startScale: scale,
        startX: t.clientX,
        startY: t.clientY,
        startPanX: pan.x,
        startPanY: pan.y,
        moved: false,
      };
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const g = gestureRef.current;

    if (g.mode === 'pinch' && e.touches.length === 2) {
      const dist = getTouchDistance(e.touches[0], e.touches[1]);
      if (g.startDist > 0) {
        const nextScale = clamp((g.startScale * dist) / g.startDist, MIN_SCALE, MAX_SCALE);
        setScale(nextScale);
        setPan((prev) => clampPan(prev.x, prev.y, nextScale));
      }
      return;
    }

    if (e.touches.length === 1) {
      const t = e.touches[0];
      const dx = t.clientX - g.startX;
      const dy = t.clientY - g.startY;
      if (Math.hypot(dx, dy) > 6) g.moved = true;

      if (g.mode === 'pan') {
        setPan(clampPan(g.startPanX + dx, g.startPanY + dy, scale));
      } else if (g.mode === 'swipe' && images.length > 1) {
        setSwipeX(dx);
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const g = gestureRef.current;

    if (g.mode === 'pinch') {
      if (e.touches.length === 0) {
        g.mode = 'none';
        if (scale < 1.05) {
          setScale(1);
          setPan({ x: 0, y: 0 });
        }
      }
      return;
    }

    if (g.mode === 'swipe') {
      if (images.length > 1 && Math.abs(swipeX) > 55) {
        if (swipeX < 0) onNext();
        else onPrev();
      } else if (!g.moved) {
        const now = Date.now();
        if (now - lastTapRef.current < 300) {
          toggleDoubleTapZoom();
          lastTapRef.current = 0;
        } else {
          lastTapRef.current = now;
        }
      }
      setSwipeX(0);
    } else if (g.mode === 'pan' && !g.moved) {
      const now = Date.now();
      if (now - lastTapRef.current < 300) {
        toggleDoubleTapZoom();
        lastTapRef.current = 0;
      } else {
        lastTapRef.current = now;
      }
    }

    g.mode = 'none';
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.35 : -0.35;
    setZoom(scale + delta);
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (scale <= 1.05) return;
    e.preventDefault();
    setIsDraggingMouse(true);
    gestureRef.current = {
      mode: 'pan',
      startDist: 0,
      startScale: scale,
      startX: e.clientX,
      startY: e.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
      moved: false,
    };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDraggingMouse || gestureRef.current.mode !== 'pan') return;
    const dx = e.clientX - gestureRef.current.startX;
    const dy = e.clientY - gestureRef.current.startY;
    if (Math.hypot(dx, dy) > 4) gestureRef.current.moved = true;
    setPan(clampPan(gestureRef.current.startPanX + dx, gestureRef.current.startPanY + dy, scale));
  };

  const handleMouseUp = () => {
    if (isDraggingMouse) {
      setIsDraggingMouse(false);
      gestureRef.current.mode = 'none';
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[200] bg-black/95 flex flex-col select-none touch-none"
      onWheel={handleWheel}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
    >
      {/* Top bar: zoom controls + close */}
      <div className="flex items-center justify-between px-3 py-3 md:px-6 md:py-4 z-[220] shrink-0">
        <div className="flex items-center gap-1 bg-white/10 backdrop-blur-md rounded-full p-1 border border-white/10">
          <button
            type="button"
            onClick={() => setZoom(scale - 0.5)}
            disabled={scale <= MIN_SCALE}
            className="w-8 h-8 flex items-center justify-center rounded-full text-white hover:bg-white/15 disabled:opacity-35 transition-colors"
            title="Зменшити"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setScale(1);
              setPan({ x: 0, y: 0 });
            }}
            className="px-2 text-xs font-bold text-white/90 tabular-nums hover:text-white min-w-[46px] text-center"
            title="Скинути масштаб"
          >
            {Math.round(scale * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom(scale + 0.5)}
            disabled={scale >= MAX_SCALE}
            className="w-8 h-8 flex items-center justify-center rounded-full text-white hover:bg-white/15 disabled:opacity-35 transition-colors"
            title="Збільшити"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        <button
          type="button"
          className="p-2.5 bg-white/10 hover:bg-white/20 rounded-full text-white transition-colors border border-white/10"
          onClick={onClose}
          title="Закрити"
        >
          <X className="w-6 h-6" />
        </button>
      </div>

      {/* Desktop prev/next arrows */}
      {images.length > 1 && (
        <>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onPrev();
            }}
            className="hidden md:flex fixed left-4 lg:left-8 top-1/2 -translate-y-1/2 p-4 bg-white/10 hover:bg-white/20 rounded-full text-white transition-all z-[220] group backdrop-blur-sm border border-white/10"
          >
            <ChevronLeft className="w-8 h-8 group-hover:-translate-x-0.5 transition-transform" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onNext();
            }}
            className="hidden md:flex fixed right-4 lg:right-8 top-1/2 -translate-y-1/2 p-4 bg-white/10 hover:bg-white/20 rounded-full text-white transition-all z-[220] group backdrop-blur-sm border border-white/10"
          >
            <ChevronRight className="w-8 h-8 group-hover:translate-x-0.5 transition-transform" />
          </button>
        </>
      )}

      {/* Main full-bleed viewport */}
      <div
        ref={containerRef}
        className={cn(
          'relative flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden md:px-20',
          scale > 1.05
            ? isDraggingMouse
              ? 'cursor-grabbing'
              : 'cursor-grab'
            : 'cursor-zoom-in'
        )}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onDoubleClick={(e) => {
          e.stopPropagation();
          toggleDoubleTapZoom();
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget && scale <= 1.05) {
            onClose();
          }
        }}
      >
        <img
          key={activeImage}
          src={images[activeImage]}
          alt={alt}
          draggable={false}
          referrerPolicy="no-referrer"
          className="w-full h-full object-contain will-change-transform"
          style={{
            transform: `translate3d(${pan.x + swipeX}px, ${pan.y}px, 0) scale(${scale})`,
            transition:
              gestureRef.current.mode === 'none' && !isDraggingMouse
                ? 'transform 160ms ease-out'
                : 'none',
          }}
        />
      </div>

      {/* Bottom indicator */}
      {images.length > 1 && (
        <div className="py-3 pb-4 flex flex-col items-center gap-2 z-[220] shrink-0">
          <div className="flex gap-1.5 flex-wrap justify-center px-4">
            {images.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => onChangeImage(idx)}
                className={cn(
                  'h-1.5 rounded-full transition-all',
                  activeImage === idx ? 'bg-white w-7' : 'bg-white/30 hover:bg-white/50 w-1.5'
                )}
              />
            ))}
          </div>
          <span className="text-white/60 text-xs font-bold tracking-widest tabular-nums">
            {activeImage + 1} / {images.length}
          </span>
        </div>
      )}
    </motion.div>
  );
};
