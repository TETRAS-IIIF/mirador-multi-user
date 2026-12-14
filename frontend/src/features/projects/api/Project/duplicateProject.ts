import storage from "../../../../utils/storage.ts";

export const duplicateProject = async (
  projectId: number,
  copyAnnotations = true,
) => {
  const token = storage.getToken();
  // The backend copies the annotations unless told not to.
  const query = copyAnnotations ? "" : "?copyAnnotations=false";
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-group-project/project/duplicate/${projectId}${query}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );
  return await response.json();
};
