'use client';

import React, { useState, useEffect } from 'react';
import TopNav from '@/components/TopNav';
import LockModal from '@/components/LockModal';
import ManagerPinModal from '@/components/ManagerPinModal';
import { Percent, Printer, BookOpen, Save, CheckCircle, Globe, FileText, Plus, Link2, Shield } from 'lucide-react';
import { toast } from 'sonner';
import { configApi, zonesApi } from '@/lib/api/client';
import { useAuthRole } from '@/hooks/useAuthUser';
import { hasAccess } from '@/lib/accessRules';
import type { VenueConfig, ZoneData, ZonePrinter } from '@/lib/api/types';
import { validatePrinterEndpoint } from '@/lib/printerValidate';
import {
  idlePingSlots,
  pingSummary,
  PRINTER_PING_COUNT,
  runTcpPrinterPingSeries,
  type PingSlot,
} from '@/lib/printerTcpTest';
import { PrinterPingIndicators } from '@/app/admin-config/PrinterPingIndicators';
import { CategoryPrinterSettings } from '@/app/admin-config/CategoryPrinterRouting';
import { ReceiptLayoutReviewer } from '@/app/admin-config/ReceiptLayoutReviewer';
import { StaffAccessRules } from '@/app/admin-config/StaffAccessRules';

interface ConfigState {
  serviceCharge: string;
  vatRate: string;
  currency: string;
  currencySymbol: string;
  printerIp: string;
  printerPort: string;
  reportPrinterName: string;
  reportPrinterIp: string;
  reportPrinterPort: string;
  houseRules: string;
  receiptHeader: string;
  receiptFooter: string;
}

interface ZonePrinterGroup {
  zoneId: string;
  zoneName: string;
  zoneColor: string;
  printers: ZonePrinter[];
  reportPrinterName: string;
  reportPrinterIp: string;
  reportPrinterPort: string;
}

const CURRENCIES = [
  { code: 'USD', symbol: '$', label: 'US Dollar' },
  { code: 'EUR', symbol: '€', label: 'Euro' },
  { code: 'GBP', symbol: '£', label: 'British Pound' },
  { code: 'THB', symbol: '฿', label: 'Thai Baht' },
  { code: 'SGD', symbol: 'S$', label: 'Singapore Dollar' },
  { code: 'AED', symbol: 'د.إ', label: 'UAE Dirham' },
  { code: 'JPY', symbol: '¥', label: 'Japanese Yen' },
  { code: 'AUD', symbol: 'A$', label: 'Australian Dollar' },
];

const DEFAULT_CONFIG: ConfigState = {
  serviceCharge: '5',
  vatRate: '10',
  currency: 'USD',
  currencySymbol: '$',
  printerIp: '192.168.1.100',
  printerPort: '9100',
  reportPrinterName: '',
  reportPrinterIp: '',
  reportPrinterPort: '9100',
  houseRules: `Welcome to NAKNAK POS.\n\n1. Minimum spend applies to all VIP and Cabana tables.\n2. Management reserves the right to refuse service.\n3. No outside food or beverages permitted.\n4. Dress code strictly enforced — smart casual required.\n5. Last orders at 1:30 AM. Venue closes at 2:00 AM.\n6. All prices include applicable taxes and service charge.\n7. Guests are responsible for their personal belongings.\n8. Photography for personal use only — no commercial shoots without prior approval.`,
  receiptHeader: 'Le Grand Skybar\n103 Preah Monivong Blvd (93), Phnom Penh 120210',
  receiptFooter: 'Thank you, see you again soon!',
};

function isDraftZonePrinterId(printerId: string): boolean {
  return printerId.startsWith('draft-');
}

function newDraftZonePrinter(zoneId: string, index: number, isDefault: boolean): ZonePrinter {
  return {
    id: `draft-${zoneId}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    zoneId,
    name: `Printer ${index}`,
    printerIp: '',
    printerPort: 9100,
    isDefault,
  };
}
type ActiveSection = 'charges' | 'currency' | 'printer' | 'categoryPrinter' | 'access' | 'rules' | 'receipt';

export default function AdminConfigPage() {
  const role = useAuthRole();
  const canDelete = hasAccess(role, 'printers.delete');
  const canSaveConfig = hasAccess(role, 'config.save');
  const canManagePrinters = hasAccess(role, 'printers.manage');
  const [isLocked, setIsLocked] = useState(false);
  const [showManagerPin, setShowManagerPin] = useState(false);
  const [config, setConfig] = useState<ConfigState>(DEFAULT_CONFIG);
  const [saved, setSaved] = useState<ConfigState>(DEFAULT_CONFIG);
  const [activeSection, setActiveSection] = useState<ActiveSection>('charges');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [defaultPingSlots, setDefaultPingSlots] = useState<PingSlot[]>(idlePingSlots);
  const [defaultPingRunning, setDefaultPingRunning] = useState(false);
  const [defaultPingDetail, setDefaultPingDetail] = useState<string | null>(null);
  const [reportPingSlots, setReportPingSlots] = useState<PingSlot[]>(idlePingSlots);
  const [reportPingRunning, setReportPingRunning] = useState(false);
  const [reportPingDetail, setReportPingDetail] = useState<string | null>(null);

  // Zone printers state — each zone has an array of printers
  const [zonePrinters, setZonePrinters] = useState<ZonePrinterGroup[]>([]);
  const [zonePrintersLoading, setZonePrintersLoading] = useState(true);
  const [zonePingSlots, setZonePingSlots] = useState<Record<string, PingSlot[]>>({});
  const [zonePingRunning, setZonePingRunning] = useState<Record<string, boolean>>({});
  const [zonePingDetail, setZonePingDetail] = useState<Record<string, string>>({});
  const [routingReloadToken, setRoutingReloadToken] = useState(0);

  // ── Fetch config from API ─────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    configApi.get()
      .then((data: VenueConfig) => {
        if (!cancelled) {
          const next: ConfigState = {
            ...(data as ConfigState),
            reportPrinterName: data.reportPrinterName ?? '',
            reportPrinterIp: data.reportPrinterIp ?? '',
            reportPrinterPort: String(data.reportPrinterPort ?? 9100),
          };
          setConfig(next);
          setSaved(next);
        }
      })
      .catch(() => { /* keep DEFAULT_CONFIG */ });
    return () => { cancelled = true; };
  }, []);

  const loadZonePrinters = React.useCallback(async () => {
    setZonePrintersLoading(true);
    try {
      const zones = await zonesApi.list();
      const groups = await Promise.all(
        zones.map(async (z: ZoneData) => {
          let printers: ZonePrinter[] = [];
          try {
            printers = await zonesApi.getPrinters(z.id);
          } catch {
            printers = [];
          }
          return {
            zoneId: z.id,
            zoneName: z.label,
            zoneColor: z.color,
            printers,
            reportPrinterName: z.reportPrinter?.name?.trim() || '',
            reportPrinterIp: z.reportPrinter?.printerIp?.trim() || '',
            reportPrinterPort: String(z.reportPrinter?.printerPort || 9100),
          };
        }),
      );
      setZonePrinters(groups);
    } catch {
      setZonePrinters([]);
      toast.error('Could not load zone printers');
    } finally {
      setZonePrintersLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadZonePrinters();
  }, [loadZonePrinters]);

  useEffect(() => {
    if (activeSection === 'categoryPrinter') {
      setRoutingReloadToken((t) => t + 1);
    }
  }, [activeSection]);

  const hasChanges = JSON.stringify(config) !== JSON.stringify(saved);

  const handleSave = async () => {
    setSaveStatus('saving');
    const next: ConfigState = {
      ...config,
      reportPrinterName: config.reportPrinterName.trim(),
      reportPrinterIp: config.reportPrinterIp.trim(),
      reportPrinterPort: String(Number(config.reportPrinterPort) || 9100),
    };
    try {
      await configApi.update({
        ...next,
        reportPrinterPort: Number(next.reportPrinterPort),
      });
      setConfig(next);
      setSaved(next);
      setSaveStatus('saved');
    } catch (err) {
      setSaveStatus('error');
      toast.error(err instanceof Error ? err.message : 'Could not save venue settings');
    }
    setTimeout(() => setSaveStatus('idle'), 2500);
  };

  const handleReset = () => {
    setConfig({ ...saved });
  };

  const handleTestPrinter = async () => {
    if (defaultPingRunning) return;
    const pre = validatePrinterEndpoint(config.printerIp, config.printerPort);
    if (!pre.ok) {
      toast.error(pre.error);
      setDefaultPingSlots(Array.from({ length: PRINTER_PING_COUNT }, () => 'fail' as PingSlot));
      setDefaultPingDetail(pre.error);
      return;
    }
    setDefaultPingRunning(true);
    setDefaultPingDetail(null);
    setDefaultPingSlots(idlePingSlots().map(() => 'idle'));
    try {
      await runTcpPrinterPingSeries(config.printerIp, config.printerPort, (index, slot) => {
        setDefaultPingSlots(prev => {
          const next = [...prev];
          next[index] = slot;
          return next;
        });
      }, ({ lastMessage, okCount }) => {
        setDefaultPingDetail(
          okCount === 0
            ? `${lastMessage} — could not reach ${config.printerIp}:${config.printerPort}.`
            : `${lastMessage} (${okCount}/${PRINTER_PING_COUNT} checks passed)`,
        );
      });
    } finally {
      setDefaultPingRunning(false);
    }
  };

  const handleTestReportPrinter = async () => {
    if (reportPingRunning) return;
    const pre = validatePrinterEndpoint(config.reportPrinterIp, config.reportPrinterPort);
    if (!pre.ok) {
      toast.error(pre.error);
      setReportPingSlots(Array.from({ length: PRINTER_PING_COUNT }, () => 'fail' as PingSlot));
      setReportPingDetail(pre.error);
      return;
    }
    setReportPingRunning(true);
    setReportPingDetail(null);
    setReportPingSlots(idlePingSlots().map(() => 'idle'));
    try {
      await runTcpPrinterPingSeries(config.reportPrinterIp, config.reportPrinterPort, (index, slot) => {
        setReportPingSlots(prev => {
          const next = [...prev];
          next[index] = slot;
          return next;
        });
      }, ({ lastMessage, okCount }) => {
        setReportPingDetail(
          okCount === 0
            ? `${lastMessage} — could not reach ${config.reportPrinterIp}:${config.reportPrinterPort}.`
            : `${lastMessage} (${okCount}/${PRINTER_PING_COUNT} checks passed)`,
        );
      });
    } finally {
      setReportPingRunning(false);
    }
  };

  const updateZoneReportPrinterField = (
    zoneId: string,
    field: 'reportPrinterName' | 'reportPrinterIp' | 'reportPrinterPort',
    value: string,
  ) => {
    setZonePrinters(prev => prev.map(zp => (zp.zoneId === zoneId ? { ...zp, [field]: value } : zp)));
  };

  const saveZoneReportPrinter = async (zoneId: string) => {
    const zone = zonePrinters.find(z => z.zoneId === zoneId);
    if (!zone || !canManagePrinters) return;
    const ip = zone.reportPrinterIp.trim();
    const port = Number(zone.reportPrinterPort) || 9100;
    if (ip) {
      const endpoint = validatePrinterEndpoint(ip, port);
      if (!endpoint.ok) {
        toast.error(endpoint.error);
        return;
      }
    }
    try {
      const updated = await zonesApi.updateReportPrinter(zoneId, {
        name: zone.reportPrinterName.trim() || undefined,
        printerIp: ip,
        printerPort: port,
      });
      setZonePrinters(prev => prev.map(zp => zp.zoneId === zoneId ? {
        ...zp,
        reportPrinterName: updated.reportPrinter?.name?.trim() || '',
        reportPrinterIp: updated.reportPrinter?.printerIp?.trim() || '',
        reportPrinterPort: String(updated.reportPrinter?.printerPort || 9100),
      } : zp));
      toast.success(ip ? `${zone.zoneName} long report printer saved` : `${zone.zoneName} long report printer cleared`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save the zone long report printer');
    }
  };

  const handleTestZoneReportPrinter = async (zoneId: string) => {
    const zone = zonePrinters.find(z => z.zoneId === zoneId);
    if (!zone) return;
    const key = `${zoneId}:report`;
    if (zonePingRunning[key]) return;
    const ip = zone.reportPrinterIp.trim();
    const port = zone.reportPrinterPort || '9100';
    const pre = validatePrinterEndpoint(ip, port);
    if (!pre.ok) {
      toast.error(pre.error);
      setZonePingSlots(prev => ({ ...prev, [key]: Array.from({ length: PRINTER_PING_COUNT }, () => 'fail' as PingSlot) }));
      setZonePingDetail(prev => ({ ...prev, [key]: pre.error }));
      return;
    }
    setZonePingRunning(prev => ({ ...prev, [key]: true }));
    setZonePingDetail(prev => ({ ...prev, [key]: '' }));
    setZonePingSlots(prev => ({ ...prev, [key]: idlePingSlots().map(() => 'idle') }));
    try {
      await runTcpPrinterPingSeries(ip, port, (index, slot) => {
        setZonePingSlots(prev => {
          const next = [...(prev[key] ?? idlePingSlots())];
          next[index] = slot;
          return { ...prev, [key]: next };
        });
      }, ({ lastMessage, okCount }) => {
        setZonePingDetail(prev => ({
          ...prev,
          [key]: okCount === 0
            ? `${lastMessage} — could not reach ${ip}:${port}.`
            : `${lastMessage} (${okCount}/${PRINTER_PING_COUNT} checks passed)`,
        }));
      });
    } finally {
      setZonePingRunning(prev => ({ ...prev, [key]: false }));
    }
  };

  const flushZonePrinter = async (zoneId: string, printer: ZonePrinter) => {
    const port = Number(printer.printerPort) || 9100;
    const endpoint = validatePrinterEndpoint(printer.printerIp, port);
    if (!endpoint.ok) {
      if (printer.printerIp.trim()) {
        throw new Error(endpoint.error);
      }
      return printer;
    }

    if (isDraftZonePrinterId(printer.id)) {
      const created = await zonesApi.addPrinter(zoneId, {
        name: printer.name.trim() || 'Printer',
        printerIp: printer.printerIp.trim(),
        printerPort: port,
        isDefault: printer.isDefault,
      });
      setZonePrinters(prev =>
        prev.map(zp =>
          zp.zoneId === zoneId
            ? { ...zp, printers: zp.printers.map(p => (p.id === printer.id ? created : p)) }
            : zp,
        ),
      );
      return created;
    }

    const updated = await zonesApi.updatePrinter(zoneId, printer.id, {
      name: printer.name.trim() || 'Printer',
      printerIp: printer.printerIp.trim(),
      printerPort: port,
      isDefault: printer.isDefault,
    });
    setZonePrinters(prev =>
      prev.map(zp =>
        zp.zoneId === zoneId
          ? { ...zp, printers: zp.printers.map(p => (p.id === printer.id ? updated : p)) }
          : zp,
      ),
    );
    return updated;
  };

  const handleTestZonePrinter = async (zoneId: string, printerId: string) => {
    const zone = zonePrinters.find(z => z.zoneId === zoneId);
    const printer = zone?.printers.find(p => p.id === printerId);
    if (!printer) return;
    const key = `${zoneId}:${printerId}`;
    if (zonePingRunning[key]) return;
    setZonePingRunning(prev => ({ ...prev, [key]: true }));
    setZonePingSlots(prev => ({ ...prev, [key]: idlePingSlots() }));
    setZonePingDetail(prev => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    try {
      let ip = printer.printerIp.trim();
      let port = printer.printerPort;
      if (ip) {
        const saved = await flushZonePrinter(zoneId, printer);
        ip = saved.printerIp.trim();
        port = saved.printerPort;
      }
      const pre = validatePrinterEndpoint(ip, port);
      if (!pre.ok) {
        toast.error(pre.error);
        setZonePingSlots(prev => ({
          ...prev,
          [key]: Array.from({ length: PRINTER_PING_COUNT }, () => 'fail' as PingSlot),
        }));
        setZonePingDetail(prev => ({ ...prev, [key]: pre.error }));
        return;
      }
      await runTcpPrinterPingSeries(ip, port, (index, slot) => {
        setZonePingSlots(prev => {
          const current = prev[key] ?? idlePingSlots();
          const next = [...current];
          next[index] = slot;
          return { ...prev, [key]: next };
        });
      }, ({ lastMessage, okCount }) => {
        setZonePingDetail(prev => ({
          ...prev,
          [key]:
            okCount === 0
              ? `${lastMessage} — could not reach ${ip}:${port}.`
              : `${lastMessage} (${okCount}/${PRINTER_PING_COUNT} checks passed)`,
        }));
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Printer test failed');
    } finally {
      setZonePingRunning(prev => ({ ...prev, [key]: false }));
    }
  };

  const updatePrinterField = (
    zoneId: string,
    printerId: string,
    field: 'name' | 'printerIp' | 'printerPort',
    value: string,
  ) => {
    setZonePrinters(prev =>
      prev.map(zp =>
        zp.zoneId === zoneId
          ? {
              ...zp,
              printers: zp.printers.map(p =>
                p.id === printerId
                  ? {
                      ...p,
                      [field]: field === 'printerPort' ? Number(value) || 9100 : value,
                    }
                  : p,
              ),
            }
          : zp,
      ),
    );
  };

  const handlePrinterFieldBlur = (zoneId: string, printerId: string) => {
    const zone = zonePrinters.find(z => z.zoneId === zoneId);
    const printer = zone?.printers.find(p => p.id === printerId);
    if (!printer) return;
    const wasDraft = isDraftZonePrinterId(printerId);
    void flushZonePrinter(zoneId, printer)
      .then(saved => {
        if (wasDraft && !isDraftZonePrinterId(saved.id)) {
          toast.success('Printer saved to zone');
        }
      })
      .catch(err => {
        toast.error(err instanceof Error ? err.message : 'Could not save printer');
      });
  };

  const setZonePrinterDefault = (zoneId: string, printerId: string) => {
    if (isDraftZonePrinterId(printerId)) {
      setZonePrinters(prev =>
        prev.map(zp =>
          zp.zoneId === zoneId
            ? {
                ...zp,
                printers: zp.printers.map(p => ({
                  ...p,
                  isDefault: p.id === printerId,
                })),
              }
            : zp,
        ),
      );
      return;
    }
    void (async () => {
      try {
        await zonesApi.updatePrinter(zoneId, printerId, { isDefault: true });
        const list = await zonesApi.getPrinters(zoneId);
        setZonePrinters(prev =>
          prev.map(zp => (zp.zoneId === zoneId ? { ...zp, printers: list } : zp)),
        );
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Could not set default printer');
      }
    })();
  };

  const addPrinterToZone = (zoneId: string) => {
    const zone = zonePrinters.find(z => z.zoneId === zoneId);
    const count = zone?.printers.length ?? 0;
    const draft = newDraftZonePrinter(zoneId, count + 1, count === 0);
    setZonePrinters(prev =>
      prev.map(zp => (zp.zoneId === zoneId ? { ...zp, printers: [...zp.printers, draft] } : zp)),
    );
  };

  const removePrinterFromZone = (zoneId: string, printerId: string) => {
    if (isDraftZonePrinterId(printerId)) {
      setZonePrinters(prev =>
        prev.map(zp =>
          zp.zoneId === zoneId
            ? { ...zp, printers: zp.printers.filter(p => p.id !== printerId) }
            : zp,
        ),
      );
      return;
    }
    void (async () => {
      try {
        await zonesApi.deletePrinter(zoneId, printerId);
        setZonePrinters(prev =>
          prev.map(zp =>
            zp.zoneId === zoneId
              ? { ...zp, printers: zp.printers.filter(p => p.id !== printerId) }
              : zp,
          ),
        );
        toast.success('Printer removed');
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Could not remove printer');
      }
    })();
  };

  const handleCurrencyChange = (code: string) => {
    const found = CURRENCIES.find(c => c.code === code);
    if (found) setConfig(p => ({ ...p, currency: found.code, currencySymbol: found.symbol }));
  };

  const SECTIONS: { id: ActiveSection; label: string; icon: React.ReactNode }[] = [
    { id: 'charges', label: 'Charges & tax', icon: <Percent size={15} /> },
    { id: 'currency', label: 'Currency', icon: <Globe size={15} /> },
    { id: 'printer', label: 'Receipt printers', icon: <Printer size={15} /> },
    { id: 'categoryPrinter', label: 'Kitchen printers', icon: <Link2 size={15} /> },
    { id: 'access', label: 'Staff access', icon: <Shield size={15} /> },
    { id: 'rules', label: 'House rules', icon: <BookOpen size={15} /> },
    { id: 'receipt', label: 'Receipt layout', icon: <FileText size={15} /> },
  ];

  const fieldClass =
    'w-full h-11 px-3 rounded-md border border-border bg-background text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-foreground/20';
  const labelClass = 'block text-sm font-medium text-foreground mb-1.5';
  const btnGhost =
    'inline-flex items-center gap-1.5 h-10 px-4 rounded-md border border-border text-sm text-foreground hover:bg-muted/50 disabled:opacity-40 disabled:cursor-not-allowed';
  const btnPrimary =
    'inline-flex items-center gap-1.5 h-10 px-4 rounded-md bg-foreground text-background text-sm font-medium hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed';

  return (
    <div className="min-h-screen bg-background">
      <TopNav onLockTerminal={() => setIsLocked(true)} />

      {isLocked && (
        <LockModal isOpen={isLocked} onClose={() => setIsLocked(false)} onUnlock={() => setIsLocked(false)} />
      )}
      {showManagerPin && (
        <ManagerPinModal isOpen={showManagerPin} onClose={() => setShowManagerPin(false)} onApprove={() => setShowManagerPin(false)} actionLabel="Save configuration" />
      )}

      <div className="w-full max-w-[1600px] mx-auto px-4 md:px-10 py-8 md:py-12">
        <div className="flex items-end justify-between gap-3 mb-8 pb-4 border-b border-border">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">Settings</h1>
            <p className="text-sm text-muted-foreground mt-0.5">Venue configuration</p>
          </div>
          {activeSection !== 'access' && canSaveConfig ? (
            <div className="flex items-center gap-2">
              {hasChanges ? (
                <button type="button" onClick={handleReset} className={btnGhost}>
                  Discard
                </button>
              ) : null}
              <button
                type="button"
                onClick={handleSave}
                disabled={!hasChanges || saveStatus === 'saving'}
                className={hasChanges || saveStatus === 'saved' ? btnPrimary : `${btnGhost} opacity-50`}
              >
                {saveStatus === 'saving' ? 'Saving…' : saveStatus === 'saved' ? (
                  <><CheckCircle size={13} /> Saved</>
                ) : (
                  <><Save size={13} /> Save</>
                )}
              </button>
            </div>
          ) : null}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[14rem_minmax(0,1fr)] gap-8 lg:gap-14">
          <nav className="lg:sticky lg:top-4 self-start">
            <div className="flex lg:flex-col gap-0.5 overflow-x-auto scrollbar-none -mx-1 px-1">
              {SECTIONS.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveSection(sec.id)}
                  className={`flex-shrink-0 flex items-center gap-2 px-3 py-2.5 rounded-md text-sm text-left ${
                    activeSection === sec.id
                      ? 'bg-muted text-foreground font-medium'
                      : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
                  }`}
                >
                  <span className="opacity-70">{sec.icon}</span>
                  {sec.label}
                </button>
              ))}
            </div>
          </nav>

          <div className="min-w-0 pb-16">

              {activeSection === 'charges' && (
                <div className="max-w-3xl space-y-8">
                  <div>
                    <h2 className="text-base font-semibold text-foreground">Charges & tax</h2>
                    <p className="text-sm text-muted-foreground mt-1">Applied to every closed check.</p>
                  </div>
                  <div className="space-y-5">
                    <div>
                      <label className={labelClass} htmlFor="svc">Service charge</label>
                      <div className="flex items-center gap-2">
                        <input
                          id="svc"
                          type="number"
                          min="0"
                          max="50"
                          step="0.5"
                          value={config.serviceCharge}
                          onChange={e => setConfig(p => ({ ...p, serviceCharge: e.target.value }))}
                          className={`${fieldClass} max-w-[8rem]`}
                        />
                        <span className="text-sm text-muted-foreground">%</span>
                      </div>
                    </div>
                    <div>
                      <label className={labelClass} htmlFor="vat">VAT</label>
                      <div className="flex items-center gap-2">
                        <input
                          id="vat"
                          type="number"
                          min="0"
                          max="30"
                          step="0.5"
                          value={config.vatRate}
                          onChange={e => setConfig(p => ({ ...p, vatRate: e.target.value }))}
                          className={`${fieldClass} max-w-[8rem]`}
                        />
                        <span className="text-sm text-muted-foreground">%</span>
                      </div>
                    </div>
                  </div>
                  <div className="border-t border-border pt-5">
                    <p className="text-[13px] font-medium text-foreground mb-3">Example on {config.currencySymbol}1,000.00</p>
                    <dl className="text-[13px] space-y-1.5">
                      <div className="flex justify-between text-muted-foreground">
                        <dt>Subtotal</dt><dd className="tabular-nums">{config.currencySymbol}1,000.00</dd>
                      </div>
                      <div className="flex justify-between text-muted-foreground">
                        <dt>Service charge ({config.serviceCharge}%)</dt>
                        <dd className="tabular-nums">{config.currencySymbol}{(1000 * parseFloat(config.serviceCharge || '0') / 100).toFixed(2)}</dd>
                      </div>
                      <div className="flex justify-between text-muted-foreground">
                        <dt>VAT ({config.vatRate}%)</dt>
                        <dd className="tabular-nums">{config.currencySymbol}{(1000 * (1 + parseFloat(config.serviceCharge || '0') / 100) * parseFloat(config.vatRate || '0') / 100).toFixed(2)}</dd>
                      </div>
                      <div className="flex justify-between font-medium text-foreground pt-1.5 border-t border-border">
                        <dt>Total</dt>
                        <dd className="tabular-nums">{config.currencySymbol}{(1000 * (1 + parseFloat(config.serviceCharge || '0') / 100) * (1 + parseFloat(config.vatRate || '0') / 100)).toFixed(2)}</dd>
                      </div>
                    </dl>
                  </div>
                </div>
              )}

              {/* Currency */}
              {activeSection === 'currency' && (
                <div className="max-w-3xl space-y-6">
                  <div>
                    <h2 className="text-base font-semibold text-foreground">Currency</h2>
                    <p className="text-sm text-muted-foreground mt-1">Shown on the POS, reports, and receipts.</p>
                  </div>
                  <div className="border border-border rounded-md divide-y divide-border">
                    {CURRENCIES.map(cur => {
                      const on = config.currency === cur.code;
                      return (
                        <button
                          key={cur.code}
                          type="button"
                          onClick={() => handleCurrencyChange(cur.code)}
                          className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/40"
                        >
                          <span className={`h-4 w-4 rounded-full border flex items-center justify-center ${on ? 'border-foreground' : 'border-border'}`}>
                            {on ? <span className="h-2 w-2 rounded-full bg-foreground" /> : null}
                          </span>
                          <span className="w-8 text-sm text-foreground">{cur.symbol}</span>
                          <span className="text-[13px] font-medium text-foreground">{cur.code}</span>
                          <span className="text-[13px] text-muted-foreground">{cur.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Printer */}
              {activeSection === 'printer' && (
                <div className="space-y-10">
                  <div>
                    <h2 className="text-base font-semibold text-foreground">Receipt printers</h2>
                    <p className="text-sm text-muted-foreground mt-1">Guest receipts use the zone printer. All zones share one long report printer, and each zone can also have its own.</p>
                  </div>

                  <section className="space-y-4">
                    <div>
                      <h3 className="text-sm font-medium text-foreground">Fallback printer</h3>
                      <p className="text-[13px] text-muted-foreground mt-0.5">Used when a zone has no printer of its own.</p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2">
                        <label className={labelClass}>IP address</label>
                        <input
                          type="text"
                          placeholder="192.168.1.100"
                          value={config.printerIp}
                          onChange={e => setConfig(p => ({ ...p, printerIp: e.target.value }))}
                          className={`${fieldClass} font-mono`}
                        />
                      </div>
                      <div>
                        <label className={labelClass}>Port</label>
                        <input
                          type="text"
                          placeholder="9100"
                          value={config.printerPort}
                          onChange={e => setConfig(p => ({ ...p, printerPort: e.target.value }))}
                          className={`${fieldClass} font-mono`}
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleTestPrinter()}
                        disabled={defaultPingRunning || !validatePrinterEndpoint(config.printerIp, config.printerPort).ok}
                        className={btnGhost}
                      >
                        {defaultPingRunning ? 'Testing…' : 'Test connection'}
                      </button>
                      <PrinterPingIndicators slots={defaultPingSlots} />
                      {pingSummary(defaultPingSlots) ? (
                        <span className="text-[13px] text-muted-foreground tabular-nums">{pingSummary(defaultPingSlots)}</span>
                      ) : null}
                    </div>
                    {defaultPingDetail ? (
                      <p className="text-[13px] text-muted-foreground">{defaultPingDetail}</p>
                    ) : null}
                  </section>

                  <section className="space-y-4 border-t border-border pt-8">
                    <div>
                      <h3 className="text-sm font-medium text-foreground">Long report printer · All zones</h3>
                      <p className="text-[13px] text-muted-foreground mt-0.5">Used when Reports prints All zones. Each zone can have its own printer below.</p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div>
                        <label className={labelClass}>Name</label>
                        <input
                          type="text"
                          placeholder="Office"
                          value={config.reportPrinterName}
                          onChange={e => setConfig(p => ({ ...p, reportPrinterName: e.target.value }))}
                          className={fieldClass}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className={labelClass}>IP address</label>
                        <input
                          type="text"
                          placeholder="172.20.15.157"
                          value={config.reportPrinterIp}
                          onChange={e => setConfig(p => ({ ...p, reportPrinterIp: e.target.value }))}
                          className={`${fieldClass} font-mono`}
                        />
                      </div>
                      <div>
                        <label className={labelClass}>Port</label>
                        <input
                          type="text"
                          placeholder="9100"
                          value={config.reportPrinterPort}
                          onChange={e => setConfig(p => ({ ...p, reportPrinterPort: e.target.value }))}
                          className={`${fieldClass} font-mono`}
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleTestReportPrinter()}
                        disabled={reportPingRunning || !validatePrinterEndpoint(config.reportPrinterIp, config.reportPrinterPort).ok}
                        className={btnGhost}
                      >
                        {reportPingRunning ? 'Testing…' : 'Test connection'}
                      </button>
                      <PrinterPingIndicators slots={reportPingSlots} />
                      {pingSummary(reportPingSlots) ? (
                        <span className="text-[13px] text-muted-foreground tabular-nums">{pingSummary(reportPingSlots)}</span>
                      ) : null}
                    </div>
                    {reportPingDetail ? (
                      <p className="text-[13px] text-muted-foreground">{reportPingDetail}</p>
                    ) : null}
                  </section>

                  <section className="space-y-4 border-t border-border pt-8">
                    <div>
                      <h3 className="text-sm font-medium text-foreground">Long report printer by zone</h3>
                      <p className="text-[13px] text-muted-foreground mt-0.5">Choose a zone on Reports, then Print long report. Click outside a field to save. Empty IP uses that zone&apos;s receipt printer.</p>
                    </div>
                    {zonePrintersLoading ? (
                      <p className="text-sm text-muted-foreground py-6 text-center">Loading zone report printers…</p>
                    ) : (
                      <div className="space-y-4">
                        {zonePrinters.map(zp => {
                          const key = `${zp.zoneId}:report`;
                          const pingSlots = zonePingSlots[key] ?? idlePingSlots();
                          const pingRunning = zonePingRunning[key] ?? false;
                          return (
                            <div key={`report-${zp.zoneId}`} className="border border-border rounded-md p-3 md:p-4 space-y-3">
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className="w-2 h-2 rounded-full flex-shrink-0"
                                  style={{ backgroundColor: zp.zoneColor }}
                                />
                                <span className="text-[13px] font-medium text-foreground truncate">{zp.zoneName}</span>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                                <div>
                                  <label className={labelClass}>Name</label>
                                  <input
                                    type="text"
                                    placeholder={zp.zoneName}
                                    value={zp.reportPrinterName}
                                    onChange={e => updateZoneReportPrinterField(zp.zoneId, 'reportPrinterName', e.target.value)}
                                    onBlur={() => void saveZoneReportPrinter(zp.zoneId)}
                                    className={fieldClass}
                                    disabled={!canManagePrinters}
                                  />
                                </div>
                                <div className="sm:col-span-2">
                                  <label className={labelClass}>IP address</label>
                                  <input
                                    type="text"
                                    placeholder="172.20.15.157"
                                    value={zp.reportPrinterIp}
                                    onChange={e => updateZoneReportPrinterField(zp.zoneId, 'reportPrinterIp', e.target.value)}
                                    onBlur={() => void saveZoneReportPrinter(zp.zoneId)}
                                    className={`${fieldClass} font-mono`}
                                    disabled={!canManagePrinters}
                                  />
                                </div>
                                <div>
                                  <label className={labelClass}>Port</label>
                                  <input
                                    type="text"
                                    placeholder="9100"
                                    value={zp.reportPrinterPort}
                                    onChange={e => updateZoneReportPrinterField(zp.zoneId, 'reportPrinterPort', e.target.value)}
                                    onBlur={() => void saveZoneReportPrinter(zp.zoneId)}
                                    className={`${fieldClass} font-mono`}
                                    disabled={!canManagePrinters}
                                  />
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => void handleTestZoneReportPrinter(zp.zoneId)}
                                  disabled={pingRunning || !validatePrinterEndpoint(zp.reportPrinterIp, zp.reportPrinterPort).ok}
                                  className={btnGhost}
                                >
                                  {pingRunning ? 'Testing…' : 'Test connection'}
                                </button>
                                <PrinterPingIndicators slots={pingSlots} />
                                {pingSummary(pingSlots) ? (
                                  <span className="text-[13px] text-muted-foreground tabular-nums">{pingSummary(pingSlots)}</span>
                                ) : null}
                              </div>
                              {zonePingDetail[key] ? (
                                <p className="text-[13px] text-muted-foreground">{zonePingDetail[key]}</p>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>

                  <section className="space-y-4 border-t border-border pt-8">
                    <div>
                      <h3 className="text-sm font-medium text-foreground">Zone printers</h3>
                      <p className="text-[13px] text-muted-foreground mt-0.5">Add a printer, then click outside the field to save. One default per zone.</p>
                    </div>

                    {zonePrintersLoading ? (
                      <p className="text-sm text-muted-foreground py-6 text-center">Loading zone printers…</p>
                    ) : (
                    <div className="space-y-4">
                      {zonePrinters.map(zp => (
                        <div key={zp.zoneId} className="border border-border rounded-md overflow-hidden">
                          <div className="flex items-center justify-between px-3 py-2 border-b border-border">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-2 h-2 rounded-full flex-shrink-0"
                                style={{ backgroundColor: zp.zoneColor }}
                              />
                              <span className="text-[13px] font-medium text-foreground truncate">{zp.zoneName}</span>
                              <span className="text-[12px] text-muted-foreground">{zp.printers.length}</span>
                            </div>
                            {canManagePrinters ? (
                            <button type="button" onClick={() => addPrinterToZone(zp.zoneId)} className={btnGhost}>
                              <Plus size={12} />
                              Add
                            </button>
                            ) : null}
                          </div>

                          {/* Printer rows */}
                          <div className="divide-y divide-border/40">
                            {zp.printers.length === 0 && (
                              <p className="px-3 py-4 text-[13px] text-muted-foreground">No printers in this zone.</p>
                            )}
                            {zp.printers.map((printer, idx) => {
                              const key = `${zp.zoneId}:${printer.id}`;
                              const pingSlots = zonePingSlots[key] ?? idlePingSlots();
                              const pingRunning = zonePingRunning[key] ?? false;
                              return (
                                <div key={printer.id} className="p-3 md:p-4 space-y-3">
                                  {/* Printer label row */}
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-medium text-muted-foreground">
                                      Printer {idx + 1}
                                      {isDraftZonePrinterId(printer.id) && (
                                        <span className="ml-2 text-amber-500/90 normal-case tracking-normal">
                                          (unsaved — enter address, then click outside the field)
                                        </span>
                                      )}
                                    </span>
                                    {canDelete && (
                                      <button
                                        type="button"
                                        onClick={() => removePrinterFromZone(zp.zoneId, printer.id)}
                                        className="text-[13px] text-muted-foreground hover:text-foreground"
                                      >
                                        Remove
                                      </button>
                                    )}
                                  </div>

                                  <div className="space-y-2">
                                    <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_5rem_auto] gap-2 items-end">
                                      <div>
                                        <label className={labelClass}>Name</label>
                                        <input
                                          type="text"
                                          placeholder="VIP Bar Printer"
                                          value={printer.name}
                                          onChange={e => updatePrinterField(zp.zoneId, printer.id, 'name', e.target.value)}
                                          onBlur={() => handlePrinterFieldBlur(zp.zoneId, printer.id)}
                                          className={fieldClass}
                                        />
                                      </div>
                                      <div>
                                        <label className={labelClass}>IP</label>
                                        <input
                                          type="text"
                                          placeholder="192.168.1.100"
                                          value={printer.printerIp}
                                          onChange={e => updatePrinterField(zp.zoneId, printer.id, 'printerIp', e.target.value)}
                                          onBlur={() => handlePrinterFieldBlur(zp.zoneId, printer.id)}
                                          className={`${fieldClass} font-mono`}
                                        />
                                      </div>
                                      <div>
                                        <label className={labelClass}>Port</label>
                                        <input
                                          type="text"
                                          placeholder="9100"
                                          value={String(printer.printerPort ?? 9100)}
                                          onChange={e => updatePrinterField(zp.zoneId, printer.id, 'printerPort', e.target.value)}
                                          onBlur={() => handlePrinterFieldBlur(zp.zoneId, printer.id)}
                                          className={`${fieldClass} font-mono`}
                                        />
                                      </div>
                                      <label className="flex items-center gap-2 pb-2 cursor-pointer select-none">
                                        <input
                                          type="radio"
                                          name={`default-printer-${zp.zoneId}`}
                                          checked={printer.isDefault}
                                          onChange={() => setZonePrinterDefault(zp.zoneId, printer.id)}
                                          className="text-primary focus:ring-primary/50"
                                        />
                                        <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">Default</span>
                                      </label>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => void handleTestZonePrinter(zp.zoneId, printer.id)}
                                        disabled={
                                          pingRunning
                                          || !validatePrinterEndpoint(printer.printerIp, printer.printerPort).ok
                                        }
                                        title={
                                          validatePrinterEndpoint(printer.printerIp, printer.printerPort).ok
                                            ? 'Test connection ×5'
                                            : 'Enter a valid IP (e.g. 192.168.1.100) and port'
                                        }
                                        className={btnGhost}
                                      >
                                        {pingRunning ? 'Testing…' : 'Test'}
                                      </button>
                                      <PrinterPingIndicators slots={pingSlots} />
                                      {pingSummary(pingSlots) && (
                                        <span className="text-[10px] text-muted-foreground tabular-nums">{pingSummary(pingSlots)}</span>
                                      )}
                                      {zonePingDetail[key] ? (
                                        <span className="text-[12px] text-muted-foreground w-full">
                                          {zonePingDetail[key]}
                                        </span>
                                      ) : null}
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                    )}
                  </section>
                </div>
              )}

              {/* Category → printer routing */}
              {activeSection === 'categoryPrinter' && (
                <div className="space-y-6">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold text-foreground">Kitchen printers</h2>
                      <p className="text-sm text-muted-foreground mt-1">Route tickets by menu category. Guest receipts are under Receipt printers.</p>
                    </div>
                    <button type="button" onClick={() => setRoutingReloadToken((t) => t + 1)} className={btnGhost}>
                      Refresh
                    </button>
                  </div>
                  <CategoryPrinterSettings reloadToken={routingReloadToken} />
                </div>
              )}

              {activeSection === 'access' && (
                <StaffAccessRules />
              )}

              {/* House Rules */}
              {activeSection === 'rules' && (
                <div className="space-y-4 max-w-4xl">
                  <div>
                    <h2 className="text-base font-semibold text-foreground">House rules</h2>
                    <p className="text-sm text-muted-foreground mt-1">Shown to staff. Not the same as Staff access.</p>
                  </div>
                  <textarea
                    value={config.houseRules}
                    onChange={e => setConfig(p => ({ ...p, houseRules: e.target.value }))}
                    rows={14}
                    className="w-full min-h-[16rem] px-3 py-2.5 rounded-md border border-border bg-background text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-foreground/20 resize-y leading-relaxed"
                    placeholder="Venue house rules"
                  />
                  <p className="text-[12px] text-muted-foreground">{config.houseRules.length} characters</p>
                </div>
              )}

              {/* Receipt Layout */}
              {activeSection === 'receipt' && (
                <div className="space-y-6 max-w-4xl">
                  <div>
                    <h2 className="text-base font-semibold text-foreground">Receipt layout</h2>
                    <p className="text-sm text-muted-foreground mt-1">Header and footer printed on guest tickets.</p>
                  </div>
                  <div>
                    <label className={labelClass}>Header</label>
                    <textarea
                      value={config.receiptHeader}
                      onChange={e => setConfig(p => ({ ...p, receiptHeader: e.target.value }))}
                      rows={3}
                      className="w-full px-3 py-2.5 rounded-md border border-border bg-background text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-foreground/20 resize-y font-mono"
                      placeholder="Venue name, address"
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Footer</label>
                    <textarea
                      value={config.receiptFooter}
                      onChange={e => setConfig(p => ({ ...p, receiptFooter: e.target.value }))}
                      rows={3}
                      className="w-full px-3 py-2.5 rounded-md border border-border bg-background text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-foreground/20 resize-y font-mono"
                      placeholder="Thank you message"
                    />
                  </div>

                  <ReceiptLayoutReviewer
                    receiptHeader={config.receiptHeader}
                    receiptFooter={config.receiptFooter}
                    currencySymbol={config.currencySymbol}
                  />
                </div>
              )}

          </div>
        </div>
      </div>
    </div>
  );
}
