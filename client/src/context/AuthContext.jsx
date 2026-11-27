import React, { createContext, useContext, useState, useEffect } from 'react';
import api from '../services/api';

const AuthContext = createContext(null);

const readStoredUser = () => {
  try {
    const saved = sessionStorage.getItem('edutrust_user') || localStorage.getItem('edutrust_user');
    return saved ? JSON.parse(saved) : null;
  } catch {
    sessionStorage.removeItem('edutrust_user');
    localStorage.removeItem('edutrust_user');
    return null;
  }
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(readStoredUser);
  const [loading, setLoading] = useState(true);

  // Fetch current user on initial mount
  useEffect(() => {
    const fetchUser = async () => {
      try {
        const token = sessionStorage.getItem('edutrust_token') || localStorage.getItem('edutrust_token');
        if (!token) {
          setUser(null);
          setLoading(false);
          return;
        }

        const res = await api.get('/auth/me');
        if (res.data.success) {
          setUser(res.data.data);
          sessionStorage.setItem('edutrust_user', JSON.stringify(res.data.data));
        }
      } catch (err) {
        console.error('Failed to verify session token:', err);
        setUser(null);
        sessionStorage.removeItem('edutrust_user');
        sessionStorage.removeItem('edutrust_token');
        localStorage.removeItem('edutrust_user');
        localStorage.removeItem('edutrust_token');
      } finally {
        setLoading(false);
      }
    };

    fetchUser();
  }, []);

  const setSession = (userData, token) => {
    setUser(userData);
    sessionStorage.setItem('edutrust_token', token);
    sessionStorage.setItem('edutrust_user', JSON.stringify(userData));
  };

  const login = async (email, password) => {
    const res = await api.post('/auth/login', { email, password });
    if (res.data.success) {
      const { user: userData } = res.data.data;
      const { token } = res.data;
      setSession(userData, token);
    }
    return res.data;
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } catch (e) {
      // ignore
    } finally {
      setUser(null);
      sessionStorage.removeItem('edutrust_token');
      sessionStorage.removeItem('edutrust_user');
      localStorage.removeItem('edutrust_token');
      localStorage.removeItem('edutrust_user');
    }
  };

  const updateUser = (updatedFields) => {
    setUser((prev) => {
      const newUser = { ...prev, ...updatedFields };
      sessionStorage.setItem('edutrust_user', JSON.stringify(newUser));
      return newUser;
    });
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, updateUser, setUser, setSession }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
