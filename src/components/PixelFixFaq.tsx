import React, { useState, useMemo } from 'react';
import { ChevronDown, Phone, MessageSquare } from 'lucide-react';

export type PixelFixFaqCategory = 'All' | 'Warranty' | 'Payments' | 'Doorstep Service';

interface FaqEntry {
  id: string;
  category: Exclude<PixelFixFaqCategory, 'All'>;
  question: string;
  answer: string;
  highlightNote?: string;
}

const PIXEL_FIX_FAQS: FaqEntry[] = [
  {
    id: 'onsite-repair-warranty',
    category: 'Warranty',
    question: 'Do you provide onsite repair warranty?',
    answer:
      'Yes. Every onsite hardware repair, component installation (RAM, SSD, thermal servicing), and Windows or software setup includes a 30-day TechVanta service warranty covering the exact issue resolved. If the same problem returns within 30 days, our engineer revisits your doorstep at ₹0 labor cost. Any new brand-sealed spare parts sourced through us carry their full official manufacturer warranty (typically 1 to 3 years).',
    highlightNote: '30-day doorstep labor warranty · Official brand warranty on parts',
  },
  {
    id: 'pay-after-service',
    category: 'Payments',
    question: 'How do I pay after service?',
    answer:
      'You pay only after your laptop or desktop is repaired, verified right in front of you, and running smoothly. Once the job is complete, you can pay our engineer via UPI (Google Pay, PhonePe, Paytm, BHIM), cash, or direct bank transfer. No advance booking fee is required for standard troubleshooting, and under our ₹0 No-Fix, No-Fee commitment, you pay nothing if we cannot resolve the fault.',
    highlightNote: 'Pay after completion · UPI, cash, or bank transfer · ₹0 advance fee',
  },
  {
    id: 'doorstep-response-time',
    category: 'Doorstep Service',
    question: 'How quickly can an engineer arrive at my home or office?',
    answer:
      'Across Guwahati and nearby Assam areas, same-day doorstep visits are typically completed within 2 to 4 hours of booking confirmation. For urgent office workstation failures or scheduled weekend slots, call or message us directly so we can assign the nearest available engineer.',
    highlightNote: 'Same-day dispatch across Guwahati & Assam · 2–4 hr typical arrival',
  },
  {
    id: 'data-safety-privacy',
    category: 'Warranty',
    question: 'Is my personal data safe during OS reinstallation or hardware repair?',
    answer:
      'Yes. All diagnostics, clean Windows 10/11 setups, and hardware upgrades are performed transparently in front of you at your home or workspace. Your device never leaves your premises unless you approve a specialized board-level lab repair, and we assist with backing up your essential documents, photos, and work folders before formatting any drive.',
    highlightNote: 'Repaired in front of you · Pre-format backup assistance included',
  },
  {
    id: 'spare-parts-pricing',
    category: 'Payments',
    question: 'Are replacement parts like SSDs, RAM, or batteries included in the base service rate?',
    answer:
      'Base service charges (starting from ₹250 for productivity software setup, ₹350 for OS installation, and ₹500 for doorstep hardware support) cover the engineer visit, complete diagnostics, and installation labor. If new hardware such as an NVMe SSD, DDR4/DDR5 RAM, charger, or battery is needed, we share the exact sealed-box price for your approval before installing—or you are welcome to supply your own part.',
    highlightNote: 'Upfront written quote before any part purchase · Bring-your-own-part friendly',
  },
  {
    id: 'office-wifi-printers',
    category: 'Doorstep Service',
    question: 'Do you also fix Wi-Fi routers, printers, and small office multi-PC setups?',
    answer:
      'Yes. In addition to individual laptops and desktops, TechVanta engineers configure dual-band Wi-Fi routers, mesh extenders, shared office printers, corporate Outlook/IMAP email clients, and multi-system workstations for homes, clinics, and local businesses across Assam.',
    highlightNote: 'Home & SMB networking · Printers, routers, and multi-PC setups',
  },
];

const CATEGORIES: PixelFixFaqCategory[] = ['All', 'Warranty', 'Payments', 'Doorstep Service'];

export interface PixelFixFaqProps {
  currentTheme: 'normal' | 'mono' | 'light';
  cardClassName?: string;
  contactPhone?: string;
  onAskQuestion?: (customText: string) => void;
}

export const PixelFixFaq: React.FC<PixelFixFaqProps> = ({
  currentTheme,
  cardClassName = '',
  contactPhone = '8638875231',
  onAskQuestion,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<PixelFixFaqCategory>('All');
  const [openId, setOpenId] = useState<string | null>(PIXEL_FIX_FAQS[0].id);

  const isLight = currentTheme === 'light';
  const isMono = currentTheme === 'mono';

  const visibleFaqs = useMemo(() => {
    if (selectedCategory === 'All') return PIXEL_FIX_FAQS;
    return PIXEL_FIX_FAQS.filter((item) => item.category === selectedCategory);
  }, [selectedCategory]);

  const handleCategoryChange = (category: PixelFixFaqCategory) => {
    setSelectedCategory(category);
    const nextList =
      category === 'All'
        ? PIXEL_FIX_FAQS
        : PIXEL_FIX_FAQS.filter((item) => item.category === category);
    setOpenId(nextList.length > 0 ? nextList[0].id : null);
  };

  const toggleItem = (id: string) => {
    setOpenId((prev) => (prev === id ? null : id));
  };

  const containerSurface = cardClassName
    ? cardClassName
    : isLight
      ? 'bg-white border-slate-200/90 text-slate-800 shadow-sm'
      : isMono
        ? 'bg-black border-2 border-zinc-800 text-zinc-100'
        : 'bg-[#18181F] border-white/10 text-slate-100';

  const dividerColor = isLight
    ? 'divide-slate-200 border-slate-200'
    : isMono
      ? 'divide-zinc-800 border-zinc-800'
      : 'divide-white/10 border-white/10';

  const accentText = isMono ? 'text-white' : 'text-[#FF5500]';
  const mutedText = isLight ? 'text-slate-600' : isMono ? 'text-zinc-400' : 'text-slate-400';
  const bodyText = isLight ? 'text-slate-700' : isMono ? 'text-zinc-300' : 'text-slate-300';
  const headingText = isLight ? 'text-slate-900' : 'text-white';

  return (
    <section
      aria-labelledby="techvanta-faq-heading"
      className={`p-6 md:p-8 rounded-3xl border ${containerSurface} space-y-6`}
    >
      {/* Header & Interactive Category Filter */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <p className={`text-xs font-semibold tracking-wide ${accentText}`}>
            Customer Support &amp; Service Policy
          </p>
          <h3
            id="techvanta-faq-heading"
            className={`text-xl md:text-2xl font-extrabold tracking-tight ${headingText}`}
            style={{ textWrap: 'balance' }}
          >
            Frequently Asked Questions
          </h3>
          <p className={`text-sm leading-relaxed ${mutedText}`}>
            Straightforward answers on onsite repair warranty, post-service payments, and doorstep engineer visits.
          </p>
        </div>

        {/* Functional Segmented Category Controls */}
        <div
          role="tablist"
          aria-label="Filter frequently asked questions by topic"
          className={`inline-flex flex-wrap items-center gap-1 p-1 rounded-xl border self-start lg:self-auto ${
            isLight
              ? 'bg-slate-100 border-slate-200/80'
              : isMono
                ? 'bg-zinc-950 border-zinc-800'
                : 'bg-black/40 border-white/10'
          }`}
        >
          {CATEGORIES.map((category) => {
            const isSelected = selectedCategory === category;
            return (
              <button
                key={category}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => handleCategoryChange(category)}
                className={`px-3 py-2 text-xs font-semibold rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 ${
                  isMono ? 'focus-visible:ring-white' : 'focus-visible:ring-[#FF5500]'
                } ${
                  isSelected
                    ? isLight
                      ? 'bg-white text-slate-900 shadow-xs'
                      : isMono
                        ? 'bg-zinc-100 text-black'
                        : 'bg-[#FF5500] text-white'
                    : isLight
                      ? 'text-slate-600 hover:text-slate-900'
                      : isMono
                        ? 'text-zinc-400 hover:text-white'
                        : 'text-slate-400 hover:text-white'
                }`}
              >
                {category}
              </button>
            );
          })}
        </div>
      </div>

      {/* Accordion List */}
      <div className={`border-t border-b divide-y ${dividerColor}`}>
        {visibleFaqs.map((item, idx) => {
          const isOpen = openId === item.id;
          const buttonId = `techvanta-faq-btn-${item.id}`;
          const panelId = `techvanta-faq-panel-${item.id}`;
          const indexLabel = String(idx + 1).padStart(2, '0');

          return (
            <div key={item.id}>
              <h4 className="m-0">
                <button
                  id={buttonId}
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => toggleItem(item.id)}
                  className={`w-full py-4 md:py-5 text-left flex items-start justify-between gap-4 transition-colors duration-150 cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset rounded-lg ${
                    isMono ? 'focus-visible:ring-white' : 'focus-visible:ring-[#FF5500]'
                  }`}
                >
                  <div className="flex items-baseline gap-3.5 min-w-0">
                    <span
                      className={`text-xs font-mono font-bold tabular-nums shrink-0 ${
                        isOpen ? accentText : mutedText
                      }`}
                    >
                      {indexLabel}.
                    </span>
                    <div className="space-y-1 min-w-0">
                      <span
                        className={`block text-sm md:text-[15px] font-bold leading-snug transition-colors ${
                          isOpen
                            ? headingText
                            : isLight
                              ? 'text-slate-800 group-hover:text-slate-950'
                              : 'text-slate-100 group-hover:text-white'
                        }`}
                      >
                        {item.question}
                      </span>
                      <span className={`block text-xs ${mutedText}`}>
                        {item.category}
                      </span>
                    </div>
                  </div>

                  <span
                    aria-hidden="true"
                    className={`mt-0.5 w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-200 ${
                      isOpen
                        ? isMono
                          ? 'rotate-180 bg-zinc-100 text-black'
                          : 'rotate-180 bg-[#FF5500]/12 text-[#FF5500]'
                        : isLight
                          ? 'bg-slate-100 text-slate-600 group-hover:text-slate-900'
                          : isMono
                            ? 'bg-zinc-900 text-zinc-400 group-hover:text-white'
                            : 'bg-white/5 text-slate-400 group-hover:text-white'
                    }`}
                  >
                    <ChevronDown size={16} />
                  </span>
                </button>
              </h4>

              {isOpen && (
                <div
                  id={panelId}
                  role="region"
                  aria-labelledby={buttonId}
                  className="pb-5 pl-8 sm:pl-9 pr-2 sm:pr-12 space-y-2.5"
                >
                  <p className={`text-sm leading-relaxed max-w-[72ch] ${bodyText}`}>
                    {item.answer}
                  </p>
                  {item.highlightNote && (
                    <p className={`text-xs font-medium ${mutedText}`}>
                      {item.highlightNote}
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Direct Support Footer Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
        <div className="space-y-0.5">
          <p className={`text-sm font-bold ${headingText}`}>
            Have a specific laptop or office IT question?
          </p>
          <p className={`text-xs ${mutedText}`}>
            Talk directly with a TechVanta engineer before booking—no obligation, ₹0 diagnostic fee if unresolvable.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {onAskQuestion && (
            <button
              type="button"
              onClick={() =>
                onAskQuestion(
                  'Hi Murari, I have a question regarding TechVanta doorstep IT support & warranty.'
                )
              }
              className={`px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 ${
                isMono
                  ? 'bg-zinc-100 hover:bg-zinc-300 text-black focus-visible:ring-white'
                  : 'bg-[#FF5500] hover:bg-[#E04B00] text-white focus-visible:ring-[#FF5500]'
              }`}
            >
              <MessageSquare size={14} />
              <span>Ask on WhatsApp</span>
            </button>
          )}
          <a
            href={`tel:${contactPhone}`}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 border transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 ${
              isLight
                ? 'bg-slate-50 hover:bg-slate-100 border-slate-300 text-slate-800 focus-visible:ring-[#FF5500]'
                : isMono
                  ? 'bg-black hover:bg-zinc-900 border-zinc-700 text-zinc-100 focus-visible:ring-white'
                  : 'bg-white/5 hover:bg-white/10 border-white/15 text-white focus-visible:ring-[#FF5500]'
            }`}
          >
            <Phone size={14} />
            <span className="tabular-nums">Call +91 {contactPhone}</span>
          </a>
        </div>
      </div>
    </section>
  );
};

export default PixelFixFaq;
