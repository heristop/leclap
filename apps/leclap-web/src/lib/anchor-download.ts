// Saves `url` as `fileName` through a throwaway link: the download path every browser has.
export const anchorDownload = (url: string, fileName: string): void => {
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};
