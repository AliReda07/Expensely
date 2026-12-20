import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import type { MonthlyReport } from '../lib/monthlyReport';

/** The signed-in user's generated monthly reports, newest first. Read-only. */
export function useMonthlyReports() {
  const { user } = useAuth();
  const [reports, setReports] = useState<MonthlyReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void (async () => {
      const { data, error: fetchError } = await supabase
        .from('monthly_reports')
        .select('data')
        .eq('user_id', user.id)
        .order('month', { ascending: false });
      if (cancelled) return;
      if (fetchError) setError('Could not load your reports.');
      else setReports((data ?? []).map((row) => row.data as MonthlyReport));
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  return { reports, loading, error };
}
