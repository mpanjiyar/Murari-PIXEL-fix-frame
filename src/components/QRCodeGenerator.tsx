import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  QrCode,
  X,
  Download,
  Copy,
  Check,
  Link,
  FileText,
  Wifi,
  User,
  Mail,
  MessageSquare,
  MapPin,
  Upload,
  Sun,
  Moon,
  Printer,
  Youtube,
  Facebook,
  Instagram,
  Linkedin,
  Github,
  Tv,
  Compass,
  AtSign,
  AlertCircle,
  CheckCircle2,
  RotateCcw,
} from 'lucide-react';
import QRCode from 'qrcode';

interface QRCodeGeneratorProps {
  currentTheme?: 'light' | 'normal' | 'mono';
  triggerToast?: (message: string, type: 'success' | 'error' | 'info') => void;
}

type QRContentType = 'url' | 'text' | 'wifi' | 'contact' | 'email' | 'sms' | 'geo';
type StudioTab = 'content' | 'style' | 'logo' | 'frame';

interface SocialPlatform {
  id: string;
  name: string;
  icon: React.ReactNode;
  prefix: string;
}

interface PrebuiltLogo {
  name: string;
  label: string;
  svgPath: string;
  color: string;
}

const PREBUILT_LOGOS: PrebuiltLogo[] = [
  {
    name: 'pixel-frame',
    label: 'Pixel Frame',
    color: '#FF5500',
    svgPath:
      'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.53c-.26-.81-1-1.4-1.9-1.4h-1v-3c0-.55-.45-1-1-1h-6v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z',
  },
  {
    name: 'instagram',
    label: 'Instagram',
    color: '#E1306C',
    svgPath:
      'M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.051.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z',
  },
  {
    name: 'youtube',
    label: 'YouTube',
    color: '#FF0000',
    svgPath:
      'M23.498 6.163a3.003 3.003 0 00-2.11-2.11C19.517 3.545 12 3.545 12 3.545s-7.517 0-9.388.508a3.003 3.003 0 00-2.11 2.11C0 8.033 0 12 0 12s0 3.967.502 5.837a3.003 3.003 0 002.11 2.11c1.871.508 9.388.508 9.388.508s7.517 0 9.388-.508a3.003 3.003 0 002.11-2.11C24 15.967 24 12 24 12s0-3.967-.502-5.837zM9.545 15.568V8.432L15.818 12l-6.273 3.568z',
  },
  {
    name: 'facebook',
    label: 'Facebook',
    color: '#1877F2',
    svgPath:
      'M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z',
  },
  {
    name: 'linkedin',
    label: 'LinkedIn',
    color: '#0A66C2',
    svgPath:
      'M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z',
  },
];

const COLOR_PRESETS = [
  { label: 'Classic Black', fg: '#111827', bg: '#FFFFFF' },
  { label: 'Pixel Frame Orange', fg: '#FF5500', bg: '#FFFFFF' },
  { label: 'Deep Slate', fg: '#0F172A', bg: '#F8FAFC' },
  { label: 'Cobalt Print', fg: '#1D4ED8', bg: '#FFFFFF' },
  { label: 'Forest Dark', fg: '#065F46', bg: '#FFFFFF' },
];

const SOCIAL_PLATFORMS: SocialPlatform[] = [
  { id: 'youtube', name: 'YouTube', icon: <Youtube size={14} />, prefix: 'https://youtube.com/' },
  { id: 'whatsapp', name: 'WhatsApp', icon: <MessageSquare size={14} />, prefix: 'https://wa.me/' },
  { id: 'facebook', name: 'Facebook', icon: <Facebook size={14} />, prefix: 'https://facebook.com/' },
  { id: 'instagram', name: 'Instagram', icon: <Instagram size={14} />, prefix: 'https://instagram.com/' },
  { id: 'linkedin', name: 'LinkedIn', icon: <Linkedin size={14} />, prefix: 'https://linkedin.com/in/' },
  { id: 'telegram', name: 'Telegram', icon: <Compass size={14} />, prefix: 'https://t.me/' },
  { id: 'github', name: 'GitHub', icon: <Github size={14} />, prefix: 'https://github.com/' },
  { id: 'spotify', name: 'Spotify', icon: <Tv size={14} />, prefix: 'https://open.spotify.com/' },
  { id: 'threads', name: 'Threads', icon: <AtSign size={14} />, prefix: 'https://threads.net/@' },
];

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

export const QRCodeGenerator: React.FC<QRCodeGeneratorProps> = ({
  currentTheme = 'normal',
  triggerToast,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [studioTab, setStudioTab] = useState<StudioTab>('content');
  const [activeType, setActiveType] = useState<QRContentType>('url');

  // Content states
  const [urlInput, setUrlInput] = useState('https://mpanjiyar100.wixsite.com/pixel-frame');
  const [textInput, setTextInput] = useState('Pixel Frame Studio — Premium Cinematography');

  const [wifiSsid, setWifiSsid] = useState('Pixel_Frame_5G');
  const [wifiPassword, setWifiPassword] = useState('creativeflow2026');
  const [wifiEncryption, setWifiEncryption] = useState<'WPA' | 'WEP' | 'nopass'>('WPA');
  const [wifiHidden, setWifiHidden] = useState(false);

  const [contactName, setContactName] = useState('Murari Panjiyar');
  const [contactOrg, setContactOrg] = useState('Pixel Frame Guwahati');
  const [contactPhone, setContactPhone] = useState('+918638875231');
  const [contactEmail, setContactEmail] = useState('Mpanjiyar100@gmail.com');
  const [contactUrl, setContactUrl] = useState('https://mpanjiyar100.wixsite.com/pixel-frame');

  const [emailTo, setEmailTo] = useState('Mpanjiyar100@gmail.com');
  const [emailSubject, setEmailSubject] = useState('Photography Inquiry - Pixel Frame');
  const [emailBody, setEmailBody] = useState('Hi Murari, I would like to book a photography session.');

  const [smsPhone, setSmsPhone] = useState('+918638875231');
  const [smsMessage, setSmsMessage] = useState('Hi Murari, checking availability for a shoot!');

  const [geoLat, setGeoLat] = useState('26.1445');
  const [geoLng, setGeoLng] = useState('91.7362');

  // Style states
  const [foregroundColor, setForegroundColor] = useState('#111827');
  const [backgroundColor, setBackgroundColor] = useState('#FFFFFF');
  const [dotStyle, setDotStyle] = useState<'square' | 'dots' | 'rounded'>('rounded');
  const [eyeStyle, setEyeStyle] = useState<'square' | 'rounded' | 'circle'>('rounded');
  const [errorCorrection, setErrorCorrection] = useState<'L' | 'M' | 'Q' | 'H'>('Q');
  const [marginSize, setMarginSize] = useState(4);
  const [darkPreview, setDarkPreview] = useState(false);

  // Logo states
  const [logoOption, setLogoOption] = useState<'none' | 'prebuilt' | 'custom'>('prebuilt');
  const [selectedPrebuiltLogo, setSelectedPrebuiltLogo] = useState<string>('pixel-frame');
  const [customLogoUrl, setCustomLogoUrl] = useState<string>('');
  const [logoScale, setLogoScale] = useState(0.2);
  const [includeLogoBg, setIncludeLogoBg] = useState(true);

  // Frame states
  const [frameStyle, setFrameStyle] = useState<'none' | 'border' | 'scan_me' | 'luxury'>('none');
  const [frameText, setFrameText] = useState('SCAN TO VIEW');
  const [frameColor, setFrameColor] = useState('#FF5500');

  // Rendered outputs
  const [qrPngUrl, setQrPngUrl] = useState<string>('');
  const [qrSvgString, setQrSvgString] = useState<string>('');
  const [copiedText, setCopiedText] = useState(false);
  const [copiedImg, setCopiedImg] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const renderTokenRef = useRef<number>(0);

  const isLight = currentTheme === 'light';
  const isMono = currentTheme === 'mono';

  // Close cleanly on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const compiledText = useMemo(() => {
    switch (activeType) {
      case 'url':
        return urlInput.trim() || 'https://mpanjiyar100.wixsite.com/pixel-frame';
      case 'text':
        return textInput || 'Pixel Frame';
      case 'wifi':
        return `WIFI:T:${wifiEncryption};S:${wifiSsid};P:${wifiPassword};H:${wifiHidden ? 'true' : 'false'};;`;
      case 'contact':
        return `BEGIN:VCARD\nVERSION:3.0\nN:${contactName}\nORG:${contactOrg}\nTEL:${contactPhone}\nEMAIL:${contactEmail}\nURL:${contactUrl}\nEND:VCARD`;
      case 'email':
        return `mailto:${emailTo}?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;
      case 'sms':
        return `SMSTO:${smsPhone}:${smsMessage}`;
      case 'geo':
        return `geo:${geoLat},${geoLng}?q=${geoLat},${geoLng}`;
      default:
        return 'https://mpanjiyar100.wixsite.com/pixel-frame';
    }
  }, [
    activeType,
    urlInput,
    textInput,
    wifiEncryption,
    wifiSsid,
    wifiPassword,
    wifiHidden,
    contactName,
    contactOrg,
    contactPhone,
    contactEmail,
    contactUrl,
    emailTo,
    emailSubject,
    emailBody,
    smsPhone,
    smsMessage,
    geoLat,
    geoLng,
  ]);

  const validation = useMemo(() => {
    if (!compiledText.trim()) return { valid: false, text: 'Enter content to generate a QR code.' };
    switch (activeType) {
      case 'url': {
        const ok = /^(https?:\/\/)?([\da-z.-]+)\.([a-z.]{2,})([/\w .\-?%&=+#]*)*\/?$/i.test(urlInput.trim());
        return ok
          ? { valid: true, text: 'Valid web link' }
          : { valid: false, text: 'Enter a valid website address' };
      }
      case 'email':
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTo.trim())
          ? { valid: true, text: 'Valid email address' }
          : { valid: false, text: 'Enter a valid email address' };
      case 'wifi':
        return wifiSsid.trim().length > 0
          ? { valid: true, text: `Network: ${wifiSsid}` }
          : { valid: false, text: 'Network name is required' };
      case 'contact':
        return contactName.trim().length > 0 && contactPhone.trim().length > 0
          ? { valid: true, text: 'vCard ready to scan' }
          : { valid: false, text: 'Name and phone are required' };
      default:
        return { valid: true, text: 'Ready to scan' };
    }
  }, [activeType, compiledText, urlInput, emailTo, wifiSsid, contactName, contactPhone]);

  // Only render the canvas while the Studio dialog is open (saves CPU/memory on page load)
  useEffect(() => {
    if (!isOpen) return;
    if (!compiledText.trim()) {
      setQrPngUrl('');
      setQrSvgString('');
      return;
    }

    const token = ++renderTokenRef.current;

    const timer = window.setTimeout(async () => {
      try {
        const qr = QRCode.create(compiledText, { errorCorrectionLevel: errorCorrection });
        const matrixSize = qr.modules.size;
        const rawMargin = marginSize * 8;
        const cellSize = 12;
        const qrBaseSize = matrixSize * cellSize;
        const frameHeight = frameStyle === 'scan_me' ? 56 : frameStyle === 'luxury' ? 68 : 0;

        const canvasWidth = qrBaseSize + rawMargin * 2;
        const canvasHeight = qrBaseSize + rawMargin * 2 + frameHeight;

        const canvas = document.createElement('canvas');
        canvas.width = canvasWidth;
        canvas.height = canvasHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.fillStyle = backgroundColor;
        ctx.fillRect(0, 0, canvasWidth, canvasHeight);

        const isEye = (r: number, c: number) =>
          (r < 7 && c < 7) || (r < 7 && c >= matrixSize - 7) || (r >= matrixSize - 7 && c < 7);

        ctx.fillStyle = foregroundColor;
        for (let r = 0; r < matrixSize; r++) {
          for (let c = 0; c < matrixSize; c++) {
            const isDark = qr.modules.get
              ? qr.modules.get(c, r)
              : qr.modules.data
                ? qr.modules.data[c * matrixSize + r]
                : false;
            if (!isDark || isEye(r, c)) continue;
            const x = rawMargin + r * cellSize;
            const y = rawMargin + c * cellSize;
            if (dotStyle === 'dots') {
              ctx.beginPath();
              ctx.arc(x + cellSize / 2, y + cellSize / 2, cellSize * 0.425, 0, Math.PI * 2);
              ctx.fill();
            } else if (dotStyle === 'rounded') {
              ctx.beginPath();
              ctx.roundRect(x + 0.5, y + 0.5, cellSize - 1, cellSize - 1, cellSize * 0.36);
              ctx.fill();
            } else {
              ctx.fillRect(x, y, cellSize, cellSize);
            }
          }
        }

        const drawEye = (ox: number, oy: number) => {
          const x = rawMargin + ox * cellSize;
          const y = rawMargin + oy * cellSize;
          const size = 7 * cellSize;
          if (eyeStyle === 'circle') {
            ctx.beginPath();
            ctx.arc(x + size / 2, y + size / 2, size / 2 - cellSize * 0.5, 0, Math.PI * 2);
            ctx.lineWidth = cellSize;
            ctx.strokeStyle = foregroundColor;
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(x + size / 2, y + size / 2, size / 2 - cellSize * 2, 0, Math.PI * 2);
            ctx.fillStyle = foregroundColor;
            ctx.fill();
          } else if (eyeStyle === 'rounded') {
            ctx.beginPath();
            ctx.roundRect(x + cellSize * 0.5, y + cellSize * 0.5, size - cellSize, size - cellSize, cellSize * 1.35);
            ctx.lineWidth = cellSize;
            ctx.strokeStyle = foregroundColor;
            ctx.stroke();

            ctx.beginPath();
            ctx.roundRect(x + cellSize * 2, y + cellSize * 2, cellSize * 3, cellSize * 3, cellSize * 0.7);
            ctx.fillStyle = foregroundColor;
            ctx.fill();
          } else {
            ctx.strokeStyle = foregroundColor;
            ctx.lineWidth = cellSize;
            ctx.strokeRect(x + cellSize * 0.5, y + cellSize * 0.5, size - cellSize, size - cellSize);
            ctx.fillStyle = foregroundColor;
            ctx.fillRect(x + cellSize * 2, y + cellSize * 2, cellSize * 3, cellSize * 3);
          }
        };

        drawEye(0, 0);
        drawEye(matrixSize - 7, 0);
        drawEye(0, matrixSize - 7);

        // Optional center logo
        if (logoOption !== 'none') {
          let loadedImg: HTMLImageElement | null = null;
          if (logoOption === 'prebuilt') {
            const preset = PREBUILT_LOGOS.find((p) => p.name === selectedPrebuiltLogo);
            if (preset) {
              const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${preset.color}"><path d="${preset.svgPath}"/></svg>`;
              const blob = new Blob([svg], { type: 'image/svg+xml' });
              const objUrl = URL.createObjectURL(blob);
              try {
                loadedImg = await loadImageElement(objUrl);
              } finally {
                URL.revokeObjectURL(objUrl);
              }
            }
          } else if (logoOption === 'custom' && customLogoUrl) {
            loadedImg = await loadImageElement(customLogoUrl);
          }

          if (loadedImg && renderTokenRef.current === token) {
            const center = rawMargin + qrBaseSize / 2;
            const maxDim = qrBaseSize * logoScale;
            let lw = maxDim;
            let lh = maxDim;
            if (loadedImg.width > loadedImg.height) {
              lh = maxDim * (loadedImg.height / loadedImg.width);
            } else {
              lw = maxDim * (loadedImg.width / loadedImg.height);
            }
            const lx = center - lw / 2;
            const ly = center - lh / 2;
            if (includeLogoBg) {
              ctx.beginPath();
              ctx.roundRect(lx - 8, ly - 8, lw + 16, lh + 16, 12);
              ctx.fillStyle = backgroundColor;
              ctx.fill();
            }
            ctx.drawImage(loadedImg, lx, ly, lw, lh);
          }
        }

        // Optional frame / caption
        if (frameStyle === 'border') {
          ctx.strokeStyle = frameColor;
          ctx.lineWidth = 5;
          ctx.strokeRect(8, 8, canvasWidth - 16, canvasHeight - 16);
        } else if (frameStyle === 'scan_me') {
          const bannerY = qrBaseSize + rawMargin * 2;
          ctx.fillStyle = frameColor;
          ctx.fillRect(0, bannerY, canvasWidth, frameHeight);
          ctx.fillStyle = '#FFFFFF';
          ctx.font = '600 18px "Plus Jakarta Sans", system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(frameText.trim().slice(0, 32) || 'SCAN ME', canvasWidth / 2, bannerY + frameHeight / 2);
        } else if (frameStyle === 'luxury') {
          ctx.strokeStyle = frameColor;
          ctx.lineWidth = 3;
          ctx.strokeRect(8, 8, canvasWidth - 16, canvasHeight - 16);
          const bannerY = qrBaseSize + rawMargin * 2;
          ctx.fillStyle = frameColor;
          ctx.fillRect(18, bannerY + 6, canvasWidth - 36, frameHeight - 20);
          ctx.fillStyle = '#FFFFFF';
          ctx.font = '600 16px "Plus Jakarta Sans", system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(frameText.trim().slice(0, 32) || 'SCAN TO VIEW', canvasWidth / 2, bannerY + (frameHeight - 8) / 2);
        }

        if (renderTokenRef.current !== token) return;
        setQrPngUrl(canvas.toDataURL('image/png'));
        canvas.width = 0;
        canvas.height = 0;

        const svgStr = await QRCode.toString(compiledText, {
          type: 'svg',
          errorCorrectionLevel: errorCorrection,
          margin: marginSize,
          color: { dark: foregroundColor, light: backgroundColor },
        });
        if (renderTokenRef.current === token) {
          setQrSvgString(svgStr);
        }
      } catch {
        // Ignore transient invalid input states cleanly
      }
    }, 90);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    isOpen,
    compiledText,
    foregroundColor,
    backgroundColor,
    dotStyle,
    eyeStyle,
    errorCorrection,
    marginSize,
    logoOption,
    selectedPrebuiltLogo,
    customLogoUrl,
    logoScale,
    includeLogoBg,
    frameStyle,
    frameText,
    frameColor,
  ]);

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      triggerToast?.('Logo file must be under 2 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (typeof ev.target?.result === 'string') {
        setCustomLogoUrl(ev.target.result);
        setLogoOption('custom');
        triggerToast?.('Custom logo added.', 'success');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleResetStyles = () => {
    setForegroundColor('#111827');
    setBackgroundColor('#FFFFFF');
    setDotStyle('rounded');
    setEyeStyle('rounded');
    setErrorCorrection('Q');
    setMarginSize(4);
    setLogoOption('prebuilt');
    setSelectedPrebuiltLogo('pixel-frame');
    setLogoScale(0.2);
    setIncludeLogoBg(true);
    setFrameStyle('none');
    setFrameText('SCAN TO VIEW');
    setFrameColor('#FF5500');
  };

  const handleCopyText = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(compiledText);
      setCopiedText(true);
      triggerToast?.('Encoded content copied.', 'success');
      setTimeout(() => setCopiedText(false), 1800);
    } catch {
      triggerToast?.('Could not copy to clipboard.', 'error');
    }
  }, [compiledText, triggerToast]);

  const handleCopyImage = useCallback(async () => {
    if (!qrPngUrl) return;
    try {
      const blob = await (await fetch(qrPngUrl)).blob();
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setCopiedImg(true);
      triggerToast?.('QR image copied.', 'success');
      setTimeout(() => setCopiedImg(false), 1800);
    } catch {
      triggerToast?.('Image copy is not supported on this browser.', 'info');
    }
  }, [qrPngUrl, triggerToast]);

  const handleDownloadPNG = () => {
    if (!qrPngUrl) return;
    const a = document.createElement('a');
    a.href = qrPngUrl;
    a.download = `pixel-frame-qr-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    triggerToast?.('PNG downloaded.', 'success');
  };

  const handleDownloadSVG = () => {
    if (!qrSvgString) return;
    const blob = new Blob([qrSvgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pixel-frame-qr-${Date.now()}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    triggerToast?.('SVG downloaded.', 'success');
  };

  const handlePrint = () => {
    if (!qrPngUrl) return;
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      triggerToast?.('Print preview could not open in this browser.', 'error');
      return;
    }
    doc.open();
    doc.write(`<!doctype html><html><head><title>Pixel Frame QR Code</title><style>
      body{font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#fff;color:#0f172a;text-align:center}
      .card{border:1px solid #e2e8f0;border-radius:20px;padding:40px;max-width:380px}
      img{width:280px;height:auto;display:block;margin:0 auto 20px}
      h1{font-size:18px;margin:0 0 8px;letter-spacing:-0.01em}
      p{font-size:12px;color:#475569;word-break:break-all;margin:0;font-family:ui-monospace,monospace}
    </style></head><body><div class="card"><img src="${qrPngUrl}" alt="QR Code" /><h1>Pixel Frame</h1><p>${escapeHtml(compiledText)}</p></div></body></html>`);
    doc.close();
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) document.body.removeChild(iframe);
        }, 1200);
      }
    }, 250);
  };

  // Studio neutral tokens
  const modalClass = isLight
    ? 'bg-white border-slate-200 text-slate-900'
    : isMono
      ? 'bg-zinc-950 border-white/15 text-zinc-100'
      : 'bg-[#0C0C0F] border-white/10 text-zinc-100';
  const dividerClass = isLight ? 'border-slate-200' : isMono ? 'border-white/15' : 'border-white/10';
  const mutedText = isLight ? 'text-slate-500' : 'text-zinc-400';
  const strongText = isLight ? 'text-slate-900' : 'text-white';
  const inputClass = isLight
    ? 'w-full min-h-[42px] px-3.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 text-sm outline-none focus:border-slate-500 transition-colors'
    : 'w-full min-h-[42px] px-3.5 rounded-lg border border-white/10 bg-white/5 text-white text-sm outline-none focus:border-white/35 transition-colors';
  const secondaryBtn = isLight
    ? 'bg-slate-50 border border-slate-200 text-slate-800 hover:bg-slate-100'
    : 'bg-white/5 border border-white/10 text-zinc-200 hover:bg-white/10';
  const primaryBtn = isMono
    ? 'bg-white hover:bg-zinc-200 text-black'
    : 'bg-brand hover:bg-brand-hover text-white';

  const typeTabs: Array<{ id: QRContentType; label: string; icon: React.ComponentType<{ size?: number }> }> = [
    { id: 'url', label: 'Link', icon: Link },
    { id: 'text', label: 'Text', icon: FileText },
    { id: 'wifi', label: 'Wi-Fi', icon: Wifi },
    { id: 'contact', label: 'Contact', icon: User },
    { id: 'email', label: 'Email', icon: Mail },
    { id: 'sms', label: 'SMS', icon: MessageSquare },
    { id: 'geo', label: 'Location', icon: MapPin },
  ];

  return (
    <>
      {/* Clean trigger button inside Pixel Frame header */}
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className={`absolute top-4 right-4 md:top-6 md:right-6 z-25 min-h-[40px] px-3 rounded-xl transition-colors border inline-flex items-center gap-2 cursor-pointer ${
          isLight
            ? 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
            : isMono
              ? 'bg-zinc-900 border-white/15 text-zinc-100 hover:bg-zinc-800'
              : 'bg-black/55 backdrop-blur-sm border-white/10 text-zinc-100 hover:border-brand/50 hover:text-white'
        }`}
        title="Open Pixel Frame QR Studio"
        id="pixel-frame-qr-generator-trigger"
      >
        <QrCode size={16} />
        <span className="text-xs font-medium whitespace-nowrap">QR Studio</span>
      </button>

      {/* Modern Photography-Studio Modal */}
      {isOpen && (
        <div
          className="fixed inset-0 z-100 flex items-center justify-center p-3 sm:p-6 bg-black/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="qr-studio-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsOpen(false);
          }}
        >
          <div
            className={`relative w-full max-w-5xl max-h-[92dvh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden ${modalClass}`}
          >
            {/* Header */}
            <div className={`flex items-center justify-between gap-4 px-5 sm:px-6 py-4 border-b ${dividerClass} shrink-0`}>
              <div className="min-w-0">
                <h3 id="qr-studio-title" className={`text-base sm:text-lg font-semibold tracking-tight ${strongText}`}>
                  Pixel Frame QR Studio
                </h3>
                <p className={`text-xs mt-0.5 ${mutedText}`}>
                  Create crisp, print-ready PNG and vector SVG QR codes directly in your browser.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleResetStyles}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${secondaryBtn}`}
                  title="Reset visual styling"
                >
                  <RotateCcw size={13} />
                  <span className="hidden sm:inline">Reset style</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label="Close QR Studio"
                  className={`w-[38px] h-[38px] rounded-lg flex items-center justify-center cursor-pointer transition-colors ${secondaryBtn}`}
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Body: Responsive 2-column studio split */}
            <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 min-h-0">
              {/* Left: Controls (7 cols) */}
              <div className={`lg:col-span-7 flex flex-col border-b lg:border-b-0 lg:border-r ${dividerClass} min-w-0`}>
                {/* Studio section tabs */}
                <div className={`flex items-center gap-1 px-5 sm:px-6 pt-4 pb-3 border-b ${dividerClass} overflow-x-auto`}>
                  {(
                    [
                      { id: 'content', label: 'Content' },
                      { id: 'style', label: 'Style & Color' },
                      { id: 'logo', label: 'Center Logo' },
                      { id: 'frame', label: 'Frame' },
                    ] as Array<{ id: StudioTab; label: string }>
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setStudioTab(t.id)}
                      className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        studioTab === t.id
                          ? isLight
                            ? 'bg-slate-900 text-white'
                            : isMono
                              ? 'bg-white text-black'
                              : 'bg-white/15 text-white'
                          : isLight
                            ? 'text-slate-600 hover:bg-slate-100'
                            : 'text-zinc-400 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <div className="p-5 sm:p-6 space-y-5">
                  {/* TAB: CONTENT */}
                  {studioTab === 'content' && (
                    <div className="space-y-5">
                      <div className="space-y-2">
                        <span className={`block text-xs font-medium ${mutedText}`}>QR type</span>
                        <div className="flex flex-wrap gap-1.5">
                          {typeTabs.map(({ id, label, icon: Icon }) => (
                            <button
                              key={id}
                              type="button"
                              onClick={() => setActiveType(id)}
                              className={`min-h-[38px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                                activeType === id
                                  ? isMono
                                    ? 'bg-white text-black border-white'
                                    : 'bg-brand text-white border-brand'
                                  : secondaryBtn
                              }`}
                            >
                              <Icon size={13} />
                              <span>{label}</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      {activeType === 'url' && (
                        <div className="space-y-4">
                          <label className="block space-y-1.5">
                            <span className={`text-xs font-medium ${mutedText}`}>Website URL</span>
                            <input
                              type="url"
                              value={urlInput}
                              onChange={(e) => setUrlInput(e.target.value)}
                              placeholder="https://example.com"
                              className={inputClass}
                            />
                          </label>
                          <div className="space-y-2">
                            <span className={`block text-xs font-medium ${mutedText}`}>
                              Social templates
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {SOCIAL_PLATFORMS.map((platform) => (
                                <button
                                  key={platform.id}
                                  type="button"
                                  onClick={() => {
                                    setActiveType('url');
                                    setUrlInput(platform.prefix);
                                  }}
                                  className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${secondaryBtn}`}
                                >
                                  {platform.icon}
                                  <span>{platform.name}</span>
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}

                      {activeType === 'text' && (
                        <label className="block space-y-1.5">
                          <span className={`text-xs font-medium ${mutedText}`}>Plain text</span>
                          <textarea
                            rows={4}
                            value={textInput}
                            onChange={(e) => setTextInput(e.target.value)}
                            placeholder="Type any message or note"
                            className={`${inputClass} py-2.5 resize-y`}
                          />
                        </label>
                      )}

                      {activeType === 'wifi' && (
                        <div className="space-y-3">
                          <label className="block space-y-1.5">
                            <span className={`text-xs font-medium ${mutedText}`}>Network name (SSID)</span>
                            <input
                              type="text"
                              value={wifiSsid}
                              onChange={(e) => setWifiSsid(e.target.value)}
                              className={inputClass}
                            />
                          </label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <label className="block space-y-1.5">
                              <span className={`text-xs font-medium ${mutedText}`}>Password</span>
                              <input
                                type="text"
                                value={wifiPassword}
                                disabled={wifiEncryption === 'nopass'}
                                onChange={(e) => setWifiPassword(e.target.value)}
                                className={`${inputClass} disabled:opacity-45`}
                              />
                            </label>
                            <label className="block space-y-1.5">
                              <span className={`text-xs font-medium ${mutedText}`}>Security</span>
                              <select
                                value={wifiEncryption}
                                onChange={(e) => setWifiEncryption(e.target.value as 'WPA' | 'WEP' | 'nopass')}
                                className={inputClass}
                              >
                                <option value="WPA">WPA / WPA2 / WPA3</option>
                                <option value="WEP">WEP</option>
                                <option value="nopass">Open (no password)</option>
                              </select>
                            </label>
                          </div>
                          <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                            <input
                              type="checkbox"
                              checked={wifiHidden}
                              onChange={(e) => setWifiHidden(e.target.checked)}
                              className="accent-brand"
                            />
                            <span className={mutedText}>Hidden network</span>
                          </label>
                        </div>
                      )}

                      {activeType === 'contact' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <label className="block space-y-1.5">
                            <span className={`text-xs font-medium ${mutedText}`}>Full name</span>
                            <input type="text" value={contactName} onChange={(e) => setContactName(e.target.value)} className={inputClass} />
                          </label>
                          <label className="block space-y-1.5">
                            <span className={`text-xs font-medium ${mutedText}`}>Organization</span>
                            <input type="text" value={contactOrg} onChange={(e) => setContactOrg(e.target.value)} className={inputClass} />
                          </label>
                          <label className="block space-y-1.5">
                            <span className={`text-xs font-medium ${mutedText}`}>Phone</span>
                            <input type="tel" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} className={inputClass} />
                          </label>
                          <label className="block space-y-1.5">
                            <span className={`text-xs font-medium ${mutedText}`}>Email</span>
                            <input type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} className={inputClass} />
                          </label>
                          <label className="block space-y-1.5 sm:col-span-2">
                            <span className={`text-xs font-medium ${mutedText}`}>Website</span>
                            <input type="url" value={contactUrl} onChange={(e) => setContactUrl(e.target.value)} className={inputClass} />
                          </label>
                        </div>
                      )}

                      {activeType === 'email' && (
                        <div className="space-y-3">
                          <label className="block space-y-1.5">
                            <span className={`text-xs font-medium ${mutedText}`}>Recipient email</span>
                            <input type="email" value={emailTo} onChange={(e) => setEmailTo(e.target.value)} className={inputClass} />
                          </label>
                          <label className="block space-y-1.5">
                            <span className={`text-xs font-medium ${mutedText}`}>Subject</span>
                            <input type="text" value={emailSubject} onChange={(e) => setEmailSubject(e.target.value)} className={inputClass} />
                          </label>
                          <label className="block space-y-1.5">
                            <span className={`text-xs font-medium ${mutedText}`}>Message</span>
                            <textarea rows={3} value={emailBody} onChange={(e) => setEmailBody(e.target.value)} className={`${inputClass} py-2.5`} />
                          </label>
                        </div>
                      )}

                      {activeType === 'sms' && (
                        <div className="space-y-3">
                          <label className="block space-y-1.5">
                            <span className={`text-xs font-medium ${mutedText}`}>Phone number</span>
                            <input type="tel" value={smsPhone} onChange={(e) => setSmsPhone(e.target.value)} className={inputClass} />
                          </label>
                          <label className="block space-y-1.5">
                            <span className={`text-xs font-medium ${mutedText}`}>Message</span>
                            <textarea rows={3} value={smsMessage} onChange={(e) => setSmsMessage(e.target.value)} className={`${inputClass} py-2.5`} />
                          </label>
                        </div>
                      )}

                      {activeType === 'geo' && (
                        <div className="grid grid-cols-2 gap-3">
                          <label className="block space-y-1.5">
                            <span className={`text-xs font-medium ${mutedText}`}>Latitude</span>
                            <input type="text" value={geoLat} onChange={(e) => setGeoLat(e.target.value)} className={`${inputClass} tabular-nums`} />
                          </label>
                          <label className="block space-y-1.5">
                            <span className={`text-xs font-medium ${mutedText}`}>Longitude</span>
                            <input type="text" value={geoLng} onChange={(e) => setGeoLng(e.target.value)} className={`${inputClass} tabular-nums`} />
                          </label>
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB: STYLE & COLOR */}
                  {studioTab === 'style' && (
                    <div className="space-y-5">
                      <div className="space-y-2">
                        <span className={`block text-xs font-medium ${mutedText}`}>Quick palettes</span>
                        <div className="flex flex-wrap gap-2">
                          {COLOR_PRESETS.map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() => {
                                setForegroundColor(preset.fg);
                                setBackgroundColor(preset.bg);
                              }}
                              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-2 cursor-pointer transition-colors ${secondaryBtn}`}
                            >
                              <span
                                className="w-3.5 h-3.5 rounded-full border border-black/15 shrink-0"
                                style={{ backgroundColor: preset.fg }}
                              />
                              <span>{preset.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <label className="space-y-1.5 block">
                          <span className={`text-xs font-medium ${mutedText}`}>Foreground</span>
                          <div className="flex items-center gap-2">
                            <input
                              type="color"
                              value={foregroundColor}
                              onChange={(e) => setForegroundColor(e.target.value)}
                              className="w-10 h-10 rounded-lg border border-white/10 bg-transparent cursor-pointer shrink-0"
                            />
                            <input
                              type="text"
                              value={foregroundColor}
                              onChange={(e) => setForegroundColor(e.target.value)}
                              className={`${inputClass} font-mono uppercase`}
                            />
                          </div>
                        </label>
                        <label className="space-y-1.5 block">
                          <span className={`text-xs font-medium ${mutedText}`}>Background</span>
                          <div className="flex items-center gap-2">
                            <input
                              type="color"
                              value={backgroundColor}
                              onChange={(e) => setBackgroundColor(e.target.value)}
                              className="w-10 h-10 rounded-lg border border-white/10 bg-transparent cursor-pointer shrink-0"
                            />
                            <input
                              type="text"
                              value={backgroundColor}
                              onChange={(e) => setBackgroundColor(e.target.value)}
                              className={`${inputClass} font-mono uppercase`}
                            />
                          </div>
                        </label>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <span className={`block text-xs font-medium ${mutedText}`}>Pattern style</span>
                          <div className="grid grid-cols-3 gap-1.5">
                            {(['square', 'rounded', 'dots'] as const).map((style) => (
                              <button
                                key={style}
                                type="button"
                                onClick={() => setDotStyle(style)}
                                className={`min-h-[38px] rounded-lg border text-xs font-medium capitalize cursor-pointer transition-colors ${
                                  dotStyle === style ? primaryBtn + ' border-transparent' : secondaryBtn
                                }`}
                              >
                                {style}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-2">
                          <span className={`block text-xs font-medium ${mutedText}`}>Corner eyes</span>
                          <div className="grid grid-cols-3 gap-1.5">
                            {(['square', 'rounded', 'circle'] as const).map((style) => (
                              <button
                                key={style}
                                type="button"
                                onClick={() => setEyeStyle(style)}
                                className={`min-h-[38px] rounded-lg border text-xs font-medium capitalize cursor-pointer transition-colors ${
                                  eyeStyle === style ? primaryBtn + ' border-transparent' : secondaryBtn
                                }`}
                              >
                                {style}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <span className={`block text-xs font-medium ${mutedText}`}>
                            Error correction
                          </span>
                          <div className="grid grid-cols-4 gap-1.5">
                            {(['L', 'M', 'Q', 'H'] as const).map((level) => (
                              <button
                                key={level}
                                type="button"
                                onClick={() => setErrorCorrection(level)}
                                className={`min-h-[38px] rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                                  errorCorrection === level ? primaryBtn + ' border-transparent' : secondaryBtn
                                }`}
                              >
                                {level}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-2">
                          <div className="flex items-center justify-between text-xs tabular-nums">
                            <span className={`font-medium ${mutedText}`}>Quiet zone margin</span>
                            <span className={`font-semibold ${strongText}`}>{marginSize}</span>
                          </div>
                          <input
                            type="range"
                            min={1}
                            max={8}
                            value={marginSize}
                            onChange={(e) => setMarginSize(Number(e.target.value))}
                            className="w-full accent-brand cursor-pointer mt-2"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* TAB: LOGO */}
                  {studioTab === 'logo' && (
                    <div className="space-y-5">
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'none', label: 'No logo' },
                            { id: 'prebuilt', label: 'Preset icon' },
                            { id: 'custom', label: 'Upload logo' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setLogoOption(opt.id)}
                            className={`min-h-[40px] rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                              logoOption === opt.id ? primaryBtn + ' border-transparent' : secondaryBtn
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      {logoOption === 'prebuilt' && (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          {PREBUILT_LOGOS.map((logo) => (
                            <button
                              key={logo.name}
                              type="button"
                              onClick={() => setSelectedPrebuiltLogo(logo.name)}
                              className={`min-h-[44px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-2 cursor-pointer transition-colors ${
                                selectedPrebuiltLogo === logo.name
                                  ? isMono
                                    ? 'bg-white text-black border-white'
                                    : 'border-brand bg-brand/10 text-white'
                                  : secondaryBtn
                              } ${selectedPrebuiltLogo === logo.name && isLight ? '!text-slate-900' : ''}`}
                            >
                              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill={logo.color}>
                                <path d={logo.svgPath} />
                              </svg>
                              <span className="truncate">{logo.label}</span>
                            </button>
                          ))}
                        </div>
                      )}

                      {logoOption === 'custom' && (
                        <div className="space-y-3">
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/*"
                            onChange={handleLogoUpload}
                            className="sr-only"
                          />
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className={`w-full min-h-[96px] rounded-xl border border-dashed flex flex-col items-center justify-center gap-2 text-xs font-medium cursor-pointer transition-colors ${secondaryBtn}`}
                          >
                            <Upload size={18} />
                            <span>{customLogoUrl ? 'Replace custom logo' : 'Upload PNG, SVG, or WebP logo (max 2 MB)'}</span>
                          </button>
                        </div>
                      )}

                      {logoOption !== 'none' && (
                        <div className="space-y-4">
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs tabular-nums">
                              <span className={mutedText}>Logo size</span>
                              <span className={`font-semibold ${strongText}`}>{Math.round(logoScale * 100)}%</span>
                            </div>
                            <input
                              type="range"
                              min={0.12}
                              max={0.28}
                              step={0.01}
                              value={logoScale}
                              onChange={(e) => setLogoScale(Number(e.target.value))}
                              className="w-full accent-brand cursor-pointer"
                            />
                          </div>
                          <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                            <input
                              type="checkbox"
                              checked={includeLogoBg}
                              onChange={(e) => setIncludeLogoBg(e.target.checked)}
                              className="accent-brand"
                            />
                            <span className={mutedText}>Clear quiet backdrop behind logo for better scanning</span>
                          </label>
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB: FRAME */}
                  {studioTab === 'frame' && (
                    <div className="space-y-5">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        {(
                          [
                            { id: 'none', label: 'None' },
                            { id: 'border', label: 'Outline' },
                            { id: 'scan_me', label: 'Scan Bar' },
                            { id: 'luxury', label: 'Studio Card' },
                          ] as const
                        ).map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setFrameStyle(f.id)}
                            className={`min-h-[40px] rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                              frameStyle === f.id ? primaryBtn + ' border-transparent' : secondaryBtn
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>

                      {frameStyle !== 'none' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {(frameStyle === 'scan_me' || frameStyle === 'luxury') && (
                            <label className="block space-y-1.5">
                              <span className={`text-xs font-medium ${mutedText}`}>Caption text</span>
                              <input
                                type="text"
                                maxLength={32}
                                value={frameText}
                                onChange={(e) => setFrameText(e.target.value)}
                                className={inputClass}
                              />
                            </label>
                          )}
                          <label className="block space-y-1.5">
                            <span className={`text-xs font-medium ${mutedText}`}>Frame color</span>
                            <div className="flex items-center gap-2">
                              <input
                                type="color"
                                value={frameColor}
                                onChange={(e) => setFrameColor(e.target.value)}
                                className="w-10 h-10 rounded-lg border border-white/10 bg-transparent cursor-pointer shrink-0"
                              />
                              <input
                                type="text"
                                value={frameColor}
                                onChange={(e) => setFrameColor(e.target.value)}
                                className={`${inputClass} font-mono uppercase`}
                              />
                            </div>
                          </label>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Right: Live Preview & Export (5 cols) */}
              <div className="lg:col-span-5 flex flex-col justify-between p-5 sm:p-6 gap-5">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-xs font-semibold ${strongText}`}>Live Preview</span>
                    <button
                      type="button"
                      onClick={() => setDarkPreview((d) => !d)}
                      className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${secondaryBtn}`}
                    >
                      {darkPreview ? <Sun size={12} /> : <Moon size={12} />}
                      <span>{darkPreview ? 'Light backdrop' : 'Dark backdrop'}</span>
                    </button>
                  </div>

                  <div
                    className={`w-full aspect-square max-w-[300px] mx-auto rounded-2xl border p-6 flex items-center justify-center transition-colors ${
                      darkPreview
                        ? 'bg-zinc-900 border-white/10'
                        : 'bg-slate-100 border-slate-200'
                    }`}
                  >
                    {qrPngUrl ? (
                      <img
                        src={qrPngUrl}
                        alt="Generated QR code preview"
                        className="w-full h-full object-contain rounded-lg"
                      />
                    ) : (
                      <QrCode size={48} className="text-slate-400" />
                    )}
                  </div>

                  <div className="flex items-center justify-center gap-1.5 text-xs">
                    {validation.valid ? (
                      <CheckCircle2 size={14} className={isLight ? 'text-emerald-600' : 'text-emerald-400'} />
                    ) : (
                      <AlertCircle size={14} className="text-amber-500" />
                    )}
                    <span className={mutedText}>{validation.text}</span>
                  </div>
                </div>

                {/* Export Controls */}
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={!qrPngUrl}
                      onClick={handleDownloadPNG}
                      className={`min-h-[44px] px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 ${primaryBtn}`}
                    >
                      <Download size={14} />
                      <span>Download PNG</span>
                    </button>
                    <button
                      type="button"
                      disabled={!qrSvgString}
                      onClick={handleDownloadSVG}
                      className={`min-h-[44px] px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 ${secondaryBtn}`}
                    >
                      <Download size={14} />
                      <span>Download SVG</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={!qrPngUrl}
                      onClick={handleCopyImage}
                      className={`min-h-[40px] px-2.5 rounded-xl text-[11px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 ${secondaryBtn}`}
                    >
                      {copiedImg ? <Check size={13} /> : <Copy size={13} />}
                      <span>{copiedImg ? 'Copied' : 'Copy QR'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyText}
                      className={`min-h-[40px] px-2.5 rounded-xl text-[11px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${secondaryBtn}`}
                    >
                      {copiedText ? <Check size={13} /> : <Link size={13} />}
                      <span>{copiedText ? 'Copied' : 'Copy data'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={!qrPngUrl}
                      onClick={handlePrint}
                      className={`min-h-[40px] px-2.5 rounded-xl text-[11px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 ${secondaryBtn}`}
                    >
                      <Printer size={13} />
                      <span>Print</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default QRCodeGenerator;
