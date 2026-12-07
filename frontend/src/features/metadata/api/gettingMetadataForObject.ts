import storage from '../../../utils/storage.ts';
import { OBJECT_TYPES } from '../../../utils/mmu_types.ts';

/** Metadata saved for an object, one entry per format. Throws on failure. */
export const fetchMetadataForObject = async (
  objectId: number,
  objectType: OBJECT_TYPES,
) => {
  const token = storage.getToken();
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/metadata/${objectType}/${objectId}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );
  if (!response.ok) {
    throw new Error(`Error getting metadata: ${response.statusText}`);
  }
  return await response.json();
};

export const gettingMetadataForObject = async (
  objectId: number,
  objectType: OBJECT_TYPES,
) => {
  try {
    return await fetchMetadataForObject(objectId, objectType);
  } catch (error) {
    console.error('Error getting metadata:', error);
    return [];
  }
};
