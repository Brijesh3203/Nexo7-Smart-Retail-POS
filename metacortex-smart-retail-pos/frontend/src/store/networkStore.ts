import { create } from 'zustand';

interface NetworkState {
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  failedCount: number;
  conflictCount: number;
  lastSyncedAt: string | null;
  lastSyncMessage: string | null;
  setOnline: (online: boolean) => void;
  setSyncing: (syncing: boolean) => void;
  setCounts: (pendingCount: number, failedCount: number, conflictCount?: number) => void;
  setSyncResult: (message: string | null) => void;
}

export const useNetworkStore = create<NetworkState>((set) => ({
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  isSyncing: false,
  pendingCount: 0,
  failedCount: 0,
  conflictCount: 0,
  lastSyncedAt: null,
  lastSyncMessage: null,
  setOnline: (isOnline) => set({ isOnline }),
  setSyncing: (isSyncing) => set({ isSyncing }),
  setCounts: (pendingCount, failedCount, conflictCount) =>
    set((s) => ({
      pendingCount,
      failedCount,
      conflictCount: conflictCount ?? s.conflictCount,
    })),
  setSyncResult: (lastSyncMessage) =>
    set({
      lastSyncMessage,
      lastSyncedAt: new Date().toISOString(),
    }),
}));
