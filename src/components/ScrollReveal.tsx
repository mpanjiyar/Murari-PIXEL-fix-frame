import React, { useMemo } from 'react';
import { motion, useReducedMotion, useScroll, useTransform } from 'motion/react';

interface ScrollRevealProps {
  children: React.ReactNode;
  className?: string;
  variant?: 'fade-up' | 'fade-in' | 'scale-up' | 'slide-left' | 'slide-right' | 'reveal-under' | 'slide-in-up';
  delay?: number;
  duration?: number;
  once?: boolean;
  threshold?: number;
  onClick?: () => void;
}

export const ScrollReveal: React.FC<ScrollRevealProps> = ({
  children,
  className = '',
  variant = 'fade-up',
  delay = 0,
  duration = 0.45,
  once = true,
  onClick,
}) => {
  const prefersReducedMotion = useReducedMotion();

  const variants = useMemo(() => {
    if (prefersReducedMotion) {
      return {
        hidden: { opacity: 1 },
        visible: { opacity: 1 },
      };
    }

    switch (variant) {
      case 'fade-in':
        return {
          hidden: { opacity: 0 },
          visible: {
            opacity: 1,
            transition: { duration, ease: [0.25, 0.1, 0.25, 1] as const, delay },
          },
        };
      case 'scale-up':
        return {
          hidden: { opacity: 0, scale: 0.96 },
          visible: {
            opacity: 1,
            scale: 1,
            transition: { duration, ease: [0.22, 1, 0.36, 1] as const, delay },
          },
        };
      case 'slide-left':
        return {
          hidden: { opacity: 0, x: 28 },
          visible: {
            opacity: 1,
            x: 0,
            transition: { duration, ease: [0.22, 1, 0.36, 1] as const, delay },
          },
        };
      case 'slide-right':
        return {
          hidden: { opacity: 0, x: -28 },
          visible: {
            opacity: 1,
            x: 0,
            transition: { duration, ease: [0.22, 1, 0.36, 1] as const, delay },
          },
        };
      case 'reveal-under':
        return {
          hidden: { opacity: 0, y: 16 },
          visible: {
            opacity: 1,
            y: 0,
            transition: { duration, ease: [0.16, 1, 0.3, 1] as const, delay },
          },
        };
      case 'slide-in-up':
        return {
          hidden: { opacity: 0, y: 14 },
          visible: {
            opacity: 1,
            y: 0,
            transition: { duration, ease: [0.22, 1, 0.36, 1] as const, delay },
          },
        };
      case 'fade-up':
      default:
        return {
          hidden: { opacity: 0, y: 20 },
          visible: {
            opacity: 1,
            y: 0,
            transition: { duration, ease: [0.22, 1, 0.36, 1] as const, delay },
          },
        };
    }
  }, [prefersReducedMotion, variant, duration, delay]);

  if (prefersReducedMotion) {
    return (
      <div className={className} onClick={onClick}>
        {children}
      </div>
    );
  }

  return (
    <motion.div
      initial="hidden"
      whileInView="visible"
      viewport={{ once, amount: 'some' }}
      variants={variants}
      className={className}
      onClick={onClick}
    >
      {children}
    </motion.div>
  );
};

interface ScrollRevealTextProps {
  text: string;
  className?: string;
  delay?: number;
  once?: boolean;
  tag?: 'h1' | 'h2' | 'h3' | 'p' | 'span';
}

export const ScrollRevealText: React.FC<ScrollRevealTextProps> = ({
  text,
  className = '',
  delay = 0,
  once = true,
  tag = 'p',
}) => {
  const prefersReducedMotion = useReducedMotion();
  const Tag = tag;

  if (prefersReducedMotion) {
    return <Tag className={className}>{text}</Tag>;
  }

  return (
    <Tag className={className}>
      <motion.span
        className="inline-block"
        initial={{ opacity: 0, y: 10 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once, amount: 'some' }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1], delay }}
      >
        {text}
      </motion.span>
    </Tag>
  );
};

interface FadeOverlayProps {
  children: React.ReactNode;
}

export const SmoothScrollParallax: React.FC<FadeOverlayProps> = ({ children }) => {
  const prefersReducedMotion = useReducedMotion();
  const { scrollY } = useScroll();
  const y = useTransform(scrollY, [0, 500], [0, -40]);
  const opacity = useTransform(scrollY, [0, 350], [1, 0.45]);

  if (prefersReducedMotion) {
    return <div className="w-full">{children}</div>;
  }

  return (
    <motion.div style={{ y, opacity }} className="w-full">
      {children}
    </motion.div>
  );
};
