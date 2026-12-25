import { sbClient } from './client';
import type { TelegramGroupRecord, TelegramGroupType } from 'src/types/kawal';

export interface TelegramGroupPayload {
  service_area: string;
  group_type: TelegramGroupType;
  group_name: string;
  chat_id: string;
  message_thread_id: number | null;
  is_active: boolean;
  notes: string | null;
}

export async function fetchTelegramGroups(): Promise<TelegramGroupRecord[]> {
  const { data, error } = await sbClient
    .from('telegram_groups')
    .select('*')
    .order('service_area', { ascending: true })
    .order('group_type', { ascending: true })
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data || []) as TelegramGroupRecord[];
}

export async function createTelegramGroup(
  payload: TelegramGroupPayload,
  createdBy?: string | null,
): Promise<TelegramGroupRecord> {
  const { data, error } = await sbClient
    .from('telegram_groups')
    .insert({
      ...payload,
      created_by: createdBy || null,
      updated_at: new Date().toISOString(),
    })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data as TelegramGroupRecord;
}

export async function updateTelegramGroup(
  id: string,
  payload: Partial<TelegramGroupPayload>,
): Promise<void> {
  const { error } = await sbClient
    .from('telegram_groups')
    .update({ ...payload, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteTelegramGroup(id: string): Promise<void> {
  const { error } = await sbClient.from('telegram_groups').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function testSendTelegramGroupMessage(group: TelegramGroupRecord): Promise<void> {
  const { data, error } = await sbClient.functions.invoke('telegram-dispatch', {
    body: {
      action: 'test_group',
      chat_id: group.chat_id,
      message_thread_id: group.message_thread_id ?? null,
      group_name: group.group_name,
      service_area: group.service_area,
      group_type: group.group_type,
    },
  });
  if (error) {
    let detail = error.message;
    try {
      const ctx = (error as unknown as { context?: Response }).context;
      if (ctx) {
        const json = (await ctx.json()) as { error?: string };
        if (json?.error) detail = json.error;
      }
    } catch {
      // ignore
    }
    throw new Error(detail);
  }
  if (data && typeof data === 'object' && 'error' in data && data.error) {
    throw new Error(String(data.error));
  }
}
