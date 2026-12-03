import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { api, setInMemoryToken } from '../services/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isDemoUser, setIsDemoUser] = useState(false);
  const [loading, setLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    try {
      const data = await api.me();
      setUser(data.user);
      setIsDemoUser(Boolean(data.isDemoUser));
    } catch {
      setUser(null);
      setIsDemoUser(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const login = async (email, password) => {
    const data = await api.login({ email, password });
    setInMemoryToken(data.token);
    setUser(data.user);
    setIsDemoUser(data.user?.email === 'demo@cloudshield.ai');
    return data;
  };

  const register = async (payload) => {
    const data = await api.register(payload);
    setInMemoryToken(data.token);
    setUser(data.user);
    setIsDemoUser(false);
    return data;
  };

  const launchDemo = async () => {
    const data = await api.demoSession();
    setInMemoryToken(data.token);
    setUser(data.user);
    setIsDemoUser(true);
    return data;
  };

  const logout = async () => {
    try {
      await api.logout();
    } catch {
      // ignore network logout failure
    }
    setInMemoryToken(null);
    setUser(null);
    setIsDemoUser(false);
  };

  return (
    <AuthContext.Provider value={{ user, isDemoUser, loading, login, register, launchDemo, logout, refreshSession }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
