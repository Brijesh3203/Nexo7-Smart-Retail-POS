import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { Employee } from '../types';

interface AuthState {
  token: string | null;
  user: Employee | null;
  setAuth: (token: string, user: Employee) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      setAuth: (token, user) => set({ token, user }),
      logout: () => set({ token: null, user: null }),
    }),
    {
      name: 'nexo7-auth',
    }
  )
);
