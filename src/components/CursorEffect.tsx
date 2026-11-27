/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef } from 'react';

export default function CursorEffect() {
  const outerCircleRef = useRef<HTMLDivElement>(null);
  const innerDotRef = useRef<HTMLDivElement>(null);

  const positionRef = useRef({ x: 0, y: 0 });
  const trailRef = useRef({ x: 0, y: 0 });
  const isHoveringRef = useRef(false);
  const isVisibleRef = useRef(false);
  const hasInitializedRef = useRef(false);

  const currentScaleRef = useRef(1);
  const currentOpacityRef = useRef(0);

  useEffect(() => {
    // Disable on touch/coarse pointer devices and when user prefers reduced motion
    const isCoarsePointer =
      window.matchMedia?.('(pointer: coarse)').matches ||
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0;
    const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (isCoarsePointer || prefersReducedMotion) return;

    let animationId: number | null = null;

    const scheduleFrame = () => {
      if (animationId === null) {
        animationId = requestAnimationFrame(tick);
      }
    };

    const tick = () => {
      animationId = null;

      const targetOpacity = isVisibleRef.current ? 1 : 0;
      const dOpacity = targetOpacity - currentOpacityRef.current;
      currentOpacityRef.current += dOpacity * 0.18;
      if (Math.abs(dOpacity) < 0.005) {
        currentOpacityRef.current = targetOpacity;
      }

      const targetScale = isHoveringRef.current ? 1.4 : 1;
      const dScale = targetScale - currentScaleRef.current;
      currentScaleRef.current += dScale * 0.22;
      if (Math.abs(dScale) < 0.005) {
        currentScaleRef.current = targetScale;
      }

      const dx = positionRef.current.x - trailRef.current.x;
      const dy = positionRef.current.y - trailRef.current.y;
      trailRef.current.x += dx * 0.24;
      trailRef.current.y += dy * 0.24;
      if (Math.abs(dx) < 0.15) trailRef.current.x = positionRef.current.x;
      if (Math.abs(dy) < 0.15) trailRef.current.y = positionRef.current.y;

      const opacityStr = currentOpacityRef.current.toFixed(3);
      const isHidden = currentOpacityRef.current < 0.01;

      if (innerDotRef.current) {
        innerDotRef.current.style.transform = `translate3d(${positionRef.current.x}px, ${positionRef.current.y}px, 0) translate(-50%, -50%)`;
        innerDotRef.current.style.opacity = opacityStr;
        innerDotRef.current.style.display = isHidden ? 'none' : 'block';
      }

      if (outerCircleRef.current) {
        outerCircleRef.current.style.transform = `translate3d(${trailRef.current.x}px, ${trailRef.current.y}px, 0) translate(-50%, -50%) scale(${currentScaleRef.current.toFixed(3)})`;
        outerCircleRef.current.style.opacity = opacityStr;
        outerCircleRef.current.style.display = isHidden ? 'none' : 'block';
      }

      const stillMoving =
        Math.abs(positionRef.current.x - trailRef.current.x) > 0.1 ||
        Math.abs(positionRef.current.y - trailRef.current.y) > 0.1 ||
        Math.abs(targetScale - currentScaleRef.current) > 0.004 ||
        Math.abs(targetOpacity - currentOpacityRef.current) > 0.004;

      if (stillMoving) {
        scheduleFrame();
      }
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (!hasInitializedRef.current) {
        positionRef.current = { x: e.clientX, y: e.clientY };
        trailRef.current = { x: e.clientX, y: e.clientY };
        hasInitializedRef.current = true;
      } else {
        positionRef.current = { x: e.clientX, y: e.clientY };
      }
      isVisibleRef.current = true;
      scheduleFrame();
    };

    const handleMouseLeave = () => {
      isVisibleRef.current = false;
      scheduleFrame();
    };

    const handleMouseEnter = () => {
      isVisibleRef.current = true;
      scheduleFrame();
    };

    const handleMouseOverClickable = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const isClickable = Boolean(
        target.tagName === 'BUTTON' ||
          target.tagName === 'A' ||
          target.closest('button') ||
          target.closest('a') ||
          target.style?.cursor === 'pointer' ||
          target.classList?.contains('clickable-item')
      );

      if (isHoveringRef.current !== isClickable) {
        isHoveringRef.current = isClickable;
        scheduleFrame();
      }
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    document.addEventListener('mouseleave', handleMouseLeave, { passive: true });
    document.addEventListener('mouseenter', handleMouseEnter, { passive: true });
    window.addEventListener('mouseover', handleMouseOverClickable, { passive: true });

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseleave', handleMouseLeave);
      document.removeEventListener('mouseenter', handleMouseEnter);
      window.removeEventListener('mouseover', handleMouseOverClickable);
      if (animationId !== null) cancelAnimationFrame(animationId);
    };
  }, []);

  return (
    <>
      <div
        id="cursor-outer-halo"
        ref={outerCircleRef}
        aria-hidden="true"
        className="fixed top-0 left-0 pointer-events-none z-[9999] w-8 h-8 rounded-full border-2 border-[#FF5500]/75 bg-[#FF5500]/5 shadow-[0_0_15px_rgba(255,85,0,0.35)]"
        style={{
          display: 'none',
          opacity: 0,
        }}
      />
      <div
        id="cursor-inner-dot"
        ref={innerDotRef}
        aria-hidden="true"
        className="fixed top-0 left-0 pointer-events-none z-[9999] w-2 h-2 rounded-full bg-white shadow-[0_0_8px_#FF5500]"
        style={{
          display: 'none',
          opacity: 0,
        }}
      />
    </>
  );
}
