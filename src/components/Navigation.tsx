import React, { useEffect, useState } from 'react';
import { Users, LayoutDashboard, Settings, CreditCard, Plus, Zap, HeartHandshake } from 'lucide-react';
import { cn } from '../lib/utils';
import { motion } from 'motion/react';

export type ViewType = 'dashboard' | 'tenants' | 'payments' | 'settings' | 'bulk-readings';

interface NavigationProps {
  currentView: ViewType;
  setView: (view: ViewType) => void;
  hasOverdueAlert?: boolean;
  onFabClick: (view: ViewType) => void;
}

export const Sidebar: React.FC<NavigationProps> = ({ currentView, setView, hasOverdueAlert, onFabClick }) => {
  // Standard 4 items with clear micro-labels
  const items = [
    { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
    { id: 'tenants', label: 'Tenants', icon: Users },
    { id: 'placeholder-fab', label: '', icon: Plus, isPlaceholder: true }, // Spacer for the FAB
    { id: 'payments', label: 'Bills', icon: CreditCard },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  // Consistent center FAB icon across all tabs aligned with core workflow
  const getFabConfig = () => {
    switch (currentView) {
      case 'payments':
        return { icon: Zap, label: 'Collect Payment', tooltip: 'Collect Tenant Payment' };
      case 'settings':
        return { icon: Zap, label: 'Add Property', tooltip: 'Register New Property' };
      case 'bulk-readings':
        return { icon: Zap, label: 'Tenants', tooltip: 'Back to Tenants Ledger' };
      case 'dashboard':
      case 'tenants':
      default:
        return { icon: Zap, label: 'Enter Meters', tooltip: 'Enter Meter Readings / Generate Bills' };
    }
  };

  const fab = getFabConfig();
  const FabIcon = fab.icon;

  // Hide floating dock while the mobile virtual keyboard or any modal is open so inputs/footers remain unobstructed
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(() =>
    typeof document !== 'undefined' && document.body.dataset.modalOpen === 'true'
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const baselineHeight = window.innerHeight;
    const handleResize = () => {
      const keyboardHeight = Math.max(window.innerHeight, baselineHeight) - vv.height;
      setIsKeyboardOpen(keyboardHeight > 160);
    };
    vv.addEventListener('resize', handleResize);
    return () => vv.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncModalState = () => {
      setIsModalOpen(document.body.dataset.modalOpen === 'true');
    };
    syncModalState();
    const observer = new MutationObserver(syncModalState);
    observer.observe(document.body, { attributes: true, attributeFilter: ['data-modal-open'] });
    return () => observer.disconnect();
  }, []);

  if (isKeyboardOpen || isModalOpen) return null;

  return (
    <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-50 w-[94%] max-w-md select-none">
      {/* Floating Pill Bottom Navigation Dock */}
      <div className="relative bg-[#181818]/95 backdrop-blur-2xl border border-[#2C2C2E] rounded-full px-2 py-1 flex items-center justify-between gap-1 shadow-[0_14px_32px_rgba(0,0,0,0.85)]">
        
        {items.map((item) => {
          if (item.isPlaceholder) {
            return <div key="fab-spacer" className="w-12 h-11 flex-1" />;
          }

          const active = currentView === item.id;
          return (
            <button
              id={`nav-tab-${item.id}`}
              key={item.id}
              onClick={() => setView(item.id as ViewType)}
              className={cn(
                "relative flex-1 py-1.5 rounded-full flex flex-col items-center justify-center transition-colors duration-150 cursor-pointer group min-h-[44px]",
                active ? "text-white" : "text-[#A1A1AA] hover:text-white"
              )}
            >
              {active && (
                <motion.div
                  layoutId="active-pill-bg"
                  className="absolute inset-0 bg-white/10 border border-white/10 rounded-full"
                  transition={{ type: "spring", stiffness: 380, damping: 30 }}
                />
              )}
              
              <span className="relative z-10 flex items-center justify-center w-5 h-5">
                <item.icon className={cn("w-5 h-5 stroke-[1.85]", active ? "text-white" : "text-[#A1A1AA] group-hover:text-white transition-colors")} />
                {item.id === 'tenants' && hasOverdueAlert && (
                  <span className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-rose-500 rounded-full ring-2 ring-[#181818]" />
                )}
              </span>

              <span className={cn(
                "relative z-10 text-[10px] font-medium leading-none mt-1 tracking-tight whitespace-nowrap",
                active ? "text-white font-semibold" : "text-[#A1A1AA] group-hover:text-white transition-colors"
              )}>
                {item.label}
              </span>
            </button>
          );
        })}

        {/* Center Primary Action Button (Meters / Collect) */}
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50">
          <motion.button
            id="center-fab-action"
            whileHover={{ scale: 1.05, y: -11 }}
            whileTap={{ scale: 0.95 }}
            initial={{ y: -10 }}
            onClick={() => onFabClick(currentView)}
            className="w-12 h-12 rounded-full bg-white text-[#050505] flex items-center justify-center shadow-[0_8px_20px_rgba(255,255,255,0.28)] hover:bg-neutral-200 transition-colors cursor-pointer"
            title={fab.tooltip}
            aria-label={fab.tooltip}
          >
            <FabIcon className="w-5 h-5 stroke-[2.3]" />
          </motion.button>
        </div>

      </div>
    </div>
  );
};
