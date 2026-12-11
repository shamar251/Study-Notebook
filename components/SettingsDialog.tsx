import React from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import AnkiSettings from '@/components/anki-settings';

interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onImport: () => void;
  onExport: () => void;
}

export default function SettingsDialog({
  open,
  onOpenChange,
  darkMode,
  onToggleDarkMode,
  onImport,
  onExport,
}: SettingsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto hide-scrollbar rounded-xl bg-card text-foreground border border-border shadow-2xl">
        <DialogHeader>
          <DialogTitle className="text-2xl font-medium tracking-tight mb-1">Settings</DialogTitle>
          <DialogDescription className="mb-4 text-sm text-muted-foreground">
            Configure your Study Notebook experience
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="rounded-lg border border-border bg-card/60 p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-medium text-sm">Dark mode</div>
                <div className="text-xs text-muted-foreground">Great for reading at night</div>
              </div>
              <Switch checked={darkMode} onCheckedChange={onToggleDarkMode} />
            </div>
          </div>
          <div className="pt-2 border-t border-border">
            <AnkiSettings />
            <div className="rounded-lg border border-border bg-card/60 p-4 shadow-sm">
              <div className="font-medium text-sm mb-2">Library</div>
              <div className="flex gap-2">
                <Button variant="outline" onClick={onImport} className="flex-1">Import</Button>
                <Button variant="outline" onClick={onExport} className="flex-1">Export</Button>
              </div>
            </div>
          </div>
        </div>
        <DialogFooter />
      </DialogContent>
    </Dialog>
  );
}
