import { supabase } from '@/utils/supabase';
import { TODO_COLUMNS } from '@/utils/dbColumns';
import type { TodoItem, TodoStatus } from '@/types';

export const VALID_TODO_STATUSES: readonly TodoStatus[] = ['Working', 'Completed', 'Idle'] as const;

export const isValidTodoStatus = (status: unknown): status is TodoStatus => {
  return typeof status === 'string' && VALID_TODO_STATUSES.includes(status as TodoStatus);
};

export const todosService = {
  /**
   * Fetch todos with flexible filtering
   */
  async getTodos(options?: {
    userId?: string;
    todoDate?: string;
    ltDate?: string;
    gteDate?: string;
    lteDate?: string;
    status?: string;
    excludeStatus?: string;
    isAllTime?: boolean;
    limit?: number;
    orderBy?: 'activity' | 'date' | 'created';
  }) {
    let query = supabase.from('todos').select(TODO_COLUMNS);

    if (options?.userId) {
      query = query.eq('user_id', options.userId);
    }
    if (options?.todoDate) {
      query = query.eq('todo_date', options.todoDate);
    }
    if (options?.ltDate) {
      query = query.lt('todo_date', options.ltDate);
    }
    if (options?.gteDate) {
      query = query.gte('todo_date', options.gteDate);
    }
    if (options?.lteDate) {
      query = query.lte('todo_date', options.lteDate);
    }
    if (options?.status) {
      query = query.eq('status', options.status);
    }
    if (options?.excludeStatus) {
      query = query.neq('status', options.excludeStatus);
    }
    if (options?.isAllTime !== undefined) {
      query = query.eq('is_all_time', options.isAllTime);
    }
    if (options?.limit) {
      query = query.limit(options.limit);
    }

    if (options?.orderBy === 'date') {
      query = query
        .order('todo_date', { ascending: false })
        .order('created_at', { ascending: false });
    } else if (options?.orderBy === 'created') {
      query = query.order('created_at', { ascending: false });
    } else {
      query = query.order('last_activity_at', { ascending: false });
    }

    const { data, error } = await query;
    return { data: (data || []) as unknown as TodoItem[], error };
  },

  /** Fetch only the latest earlier todo date for carry-over. */
  async getLatestTodoDateBefore(userId: string, beforeDate: string) {
    const { data, error } = await supabase
      .from('todos')
      .select('todo_date')
      .eq('user_id', userId)
      .lt('todo_date', beforeDate)
      .order('todo_date', { ascending: false })
      .limit(1)
      .maybeSingle();
    return { data: data?.todo_date ?? null, error };
  },

  /**
   * Create a new todo item.
   * Defaults to 'Working' if no valid status is provided.
   */
  async createTodo(todo: Partial<TodoItem>) {
    const status: TodoStatus = isValidTodoStatus(todo.status) ? todo.status : 'Working';
    const { data, error } = await supabase
      .from('todos')
      .insert({
        ...todo,
        status,
      } as any)
      .select(TODO_COLUMNS)
      .single();
    return { data: data as unknown as TodoItem | null, error };
  },

  /**
   * Bulk create todo items.
   * Defaults each item to 'Working' if status is omitted.
   */
  async bulkCreateTodos(todos: Partial<TodoItem>[]) {
    const withDefaults = todos.map((t) => ({
      ...t,
      status: isValidTodoStatus(t.status) ? t.status : 'Working',
    }));
    const { data, error } = await supabase
      .from('todos')
      .insert(withDefaults as any)
      .select(TODO_COLUMNS);
    return { data: (data || []) as unknown as TodoItem[], error };
  },

  /**
   * Update an existing todo item
   */
  async updateTodo(id: string, updates: Partial<TodoItem>) {
    const sanitizedUpdates: Partial<TodoItem> = { ...updates };
    if (sanitizedUpdates.status !== undefined && !isValidTodoStatus(sanitizedUpdates.status)) {
      delete sanitizedUpdates.status;
    }
    const { data, error } = await supabase
      .from('todos')
      .update({
        ...sanitizedUpdates,
        last_activity_at: new Date().toISOString(),
      } as any)
      .eq('id', id)
      .select(TODO_COLUMNS)
      .single();
    return { data: data as unknown as TodoItem | null, error };
  },

  /**
   * Delete a todo item or array of ids
   */
  async deleteTodo(id: string | string[]) {
    if (Array.isArray(id)) {
      if (id.length === 0) return { data: [], error: null };
      const { data, error } = await supabase.from('todos').delete().in('id', id);
      return { data, error };
    } else {
      const { data, error } = await supabase.from('todos').delete().eq('id', id);
      return { data, error };
    }
  },

  /**
   * Fetch distinct YYYY-MM periods that have submitted (non-idle) todos
   */
  async getAvailableArchivePeriods(options?: { userId?: string }) {
    try {
      const { data: rpcData, error: rpcErr } = await supabase.rpc('get_todo_archive_periods', {
        p_user_id: options?.userId || null,
      });
      if (!rpcErr && Array.isArray(rpcData) && rpcData.length > 0) {
        const periods = rpcData
          .map((r: any) => (typeof r === 'string' ? r : r.period))
          .filter((s: string) => typeof s === 'string' && /^\d{4}-\d{2}$/.test(s));
        return { data: periods, error: null };
      }
    } catch {
      // Fall back to table query
    }

    let query = supabase
      .from('todos')
      .select('todo_date')
      .neq('status', 'Idle')
      .order('todo_date', { ascending: false });

    if (options?.userId) {
      query = query.eq('user_id', options.userId);
    }

    const { data, error } = await query;
    if (error || !data) {
      return { data: [] as string[], error };
    }

    const uniquePeriods = Array.from(
      new Set(
        data
          .map((row: any) =>
            typeof row.todo_date === 'string' ? row.todo_date.substring(0, 7) : ''
          )
          .filter((s: string) => /^\d{4}-\d{2}$/.test(s))
      )
    ).sort((a, b) => b.localeCompare(a));

    return { data: uniquePeriods, error: null };
  },
};

