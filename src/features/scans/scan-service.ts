import { reportFailure, track } from '@/lib/telemetry';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import { apiRequest } from '@/lib/api';
import { getSupabaseClient } from '@/lib/supabase';

import { confirmedRows, parseScanResponse, type ScanDraft } from './scan-types';

export async function capturePhoto(source: 'camera' | 'gallery', householdId: string): Promise<{ uri: string; scanId: string } | null> {
  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new Error('Camera access is needed to take a photo. You can choose a photo or enter items manually.');
  }
  const result = source === 'camera'
    ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9, exif: false })
    : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9, exif: false });
  if (result.canceled) return null;
  const asset = result.assets[0];
  const context = ImageManipulator.manipulate(asset.uri);
  const scale = Math.min(1, 1600 / Math.max(asset.width, asset.height));
  context.resize({ width: Math.max(1, Math.round(asset.width * scale)), height: Math.max(1, Math.round(asset.height * scale)) });
  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
  const directory = new Directory(Paths.document, 'grocery-scans', householdId);
  directory.create({ intermediates: true, idempotent: true });
  const scanId = Crypto.randomUUID();
  const destination = new File(directory, `${scanId}.jpg`);
  new File(saved.uri).move(destination);
  rendered.release(); context.release();
  return { uri: destination.uri, scanId };
}

export async function uploadPhoto(draft: ScanDraft, householdId: string) {
  const file = new File(draft.photoUri);
  if (!file.exists) throw new Error('This photo is no longer on the device. Start a new scan or enter items manually.');
  if (file.size > 6 * 1024 * 1024) throw new Error('This photo is too large. Choose a smaller photo.');
  const { error } = await getSupabaseClient().storage.from('grocery-images').upload(`${householdId}/${draft.scanId}.jpg`, await file.arrayBuffer(), { contentType: 'image/jpeg', upsert: false });
  // The UUID path is immutable. A repeated upload after a lost response can safely use the existing object.
  if (error && !('statusCode' in error && String(error.statusCode) === '409')) throw new Error('Photo upload failed. Your photo is retained; please try again.');
}

export async function analyzePhoto(draft: ScanDraft, householdId: string) {
  const started = Date.now();
  track('scan_started', { attempt: draft.attempt });
  try {
  const response = await apiRequest<unknown>('/v1/scans', { method: 'POST', body: {
    scan_id: draft.scanId, household_id: householdId, task_id: draft.taskId, attempt_number: draft.attempt,
  } });
  const result = parseScanResponse(response);
  track('scan_result', { item_count: result.candidates.length, latency_ms: Date.now() - started });
  return result;
  } catch (error) { reportFailure('scan', error); throw error; }
}

export async function confirmScan(draft: ScanDraft) {
  if (!draft.result) throw new Error('Analyze a photo before confirming.');
  const { error } = await getSupabaseClient().rpc('confirm_grocery_scan', {
    p_id: draft.scanId, p_items: confirmedRows(draft.result.candidates), p_confirmed: true,
  });
  if (error) throw new Error('Could not confirm these items. Your edits are retained; please try again.');
  track('scan_confirmed', { item_count: confirmedRows(draft.result.candidates).length });
}

export async function removeScanPhoto(draft: ScanDraft, householdId: string) {
  // Works even when upload succeeded but analysis did not create a scan row.
  const { error } = await getSupabaseClient().storage.from('grocery-images').remove([`${householdId}/${draft.scanId}.jpg`]);
  if (error) throw new Error('Could not delete the saved photo. Please try again.');
  const file = new File(draft.photoUri);
  if (file.exists) file.delete();
}
