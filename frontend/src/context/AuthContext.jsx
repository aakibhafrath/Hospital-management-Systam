import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import api from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const raw = localStorage.getItem('hms_user');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(true);

  const clearSession = useCallback(() => {
    localStorage.removeItem('hms_token');
    localStorage.removeItem('hms_user');
    setUser(null);
  }, []);

  useEffect(() => {
    const token = localStorage.getItem('hms_token');
    if (!token) {
      setLoading(false);
      return;
    }
    api
      .get('/auth/me')
      .then((res) => {
        setUser(res.data.user);
        localStorage.setItem('hms_user', JSON.stringify(res.data.user));
      })
      .catch(() => clearSession())
      .finally(() => setLoading(false));
  }, [clearSession]);

  useEffect(() => {
    const onExpired = () => clearSession();
    window.addEventListener('hms:session-expired', onExpired);
    return () => window.removeEventListener('hms:session-expired', onExpired);
  }, [clearSession]);

  const login = async (email, password) => {
    const res = await api.post('/auth/login', { email, password });
    localStorage.setItem('hms_token', res.data.token);
    localStorage.setItem('hms_user', JSON.stringify(res.data.user));
    setUser(res.data.user);
    return res.data.user;
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // ignore if already expired
    }
    clearSession();
  };

  const can = useCallback(
    (moduleName, action = 'read') => {
      const perms = user?.permissions || [];
      if (perms.includes('*')) return true;
      if (perms.includes(moduleName)) return true;
      if (action === 'read' && (perms.includes(`${moduleName}:read`) || perms.includes(`${moduleName}:self`))) {
        return true;
      }
      return false;
    },
    [user]
  );

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, can }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
