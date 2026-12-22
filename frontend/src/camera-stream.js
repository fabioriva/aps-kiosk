export function cameraStream(image, path) {
  image.src = path;
  return { destroy: () => image.removeAttribute('src') };
}
