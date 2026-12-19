// Fila de envio de vídeos para o Mux. Fica fora das telas: o envio continua enquanto o administrador
// navega pelo painel, e o quadro de envios (UploadTray.jsx) mostra o progresso.
// Recarregar ou fechar a aba interrompe o envio: o arquivo escolhido só existe na memória da página.
import { supabase } from "./supabase";
import { createMuxUpload, deleteMuxAsset, uploadFileToMux } from "./mux";

let jobs = []; // lista imutável (useSyncExternalStore)
let version = 0; // sobe quando um envio muda a aula no banco; a tela de aulas recarrega
let running = false;
let sequence = 0;
const controllers = new Map();
const listeners = new Set();

export const subscribeUploads = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const getUploads = () => jobs;
export const getUploadsVersion = () => version;
export const isUploadActive = (job) => job.status === "queued" || job.status === "sending";
export const hasActiveUploads = () => jobs.some(isUploadActive);
const activeJobFor = (lessonId) => jobs.find((job) => job.lessonId === lessonId && isUploadActive(job));

const warnBeforeLeaving = (event) => {
  event.preventDefault();
  event.returnValue = "";
};

function setJobs(next) {
  jobs = next;
  if (hasActiveUploads()) window.addEventListener("beforeunload", warnBeforeLeaving);
  else window.removeEventListener("beforeunload", warnBeforeLeaving);
  listeners.forEach((listener) => listener());
}

function changed() {
  version += 1;
  listeners.forEach((listener) => listener());
}

const findJob = (id) => jobs.find((job) => job.id === id);
const patchJob = (id, changes) => setJobs(jobs.map((job) => (job.id === id ? { ...job, ...changes } : job)));

async function updateLesson(lessonId, values) {
  const { error } = await supabase.from("product_lessons").update(values).eq("id", lessonId).select("id").single();
  if (error) throw new Error(`O vídeo não foi ligado à aula: ${error.message}`);
}

// Aula nova sem o vídeo fica marcada com erro, para não parecer que ainda está enviando.
async function markFailed(job) {
  if (!job.isNew || job.uploaded) return;
  await supabase.from("product_lessons").update({ mux_status: "errored" }).eq("id", job.lessonId);
}

async function run(job) {
  const controller = new AbortController();
  controllers.set(job.id, controller);
  patchJob(job.id, { status: "sending", error: "" });
  try {
    let { upload } = job;
    if (!upload) {
      upload = await createMuxUpload();
      if (job.isNew) await updateLesson(job.lessonId, { mux_upload_id: upload.uploadId, mux_status: "uploading" });
      patchJob(job.id, { upload });
    }
    if (!job.uploaded) {
      await uploadFileToMux({ file: job.file, url: upload.url, signal: controller.signal, onProgress: (progress) => patchJob(job.id, { progress }) });
      patchJob(job.id, { uploaded: true, progress: 100 });
    }
    const latest = findJob(job.id);
    if (!latest) return;
    // Só agora a aula passa a apontar para o vídeo novo (numa troca, o antigo ficou no ar até aqui).
    await updateLesson(job.lessonId, {
      video_provider: "mux",
      content_type: "video",
      video_url: null,
      mux_upload_id: upload.uploadId,
      mux_asset_id: null,
      mux_playback_id: null,
      mux_status: "processing",
      duration_seconds: null,
      ...(latest.publish ? { status: "published" } : {}),
    });
    if (job.replacedAssetId) deleteMuxAsset(job.replacedAssetId).catch(() => {});
    patchJob(job.id, { status: "done", file: null });
  } catch (error) {
    const latest = findJob(job.id);
    if (!latest || latest.cancelled) return;
    // Marca a aula antes de tirar o envio de "ativo", para a consulta ao Mux não passar na frente.
    await markFailed(latest);
    if (!findJob(job.id)) return;
    // Se o arquivo não chegou, a próxima tentativa pede um endereço de envio novo.
    patchJob(job.id, { status: "failed", error: error.message || "Falha ao enviar o vídeo.", ...(latest.uploaded ? {} : { upload: null, progress: 0 }) });
  } finally {
    controllers.delete(job.id);
    changed();
  }
}

function pump() {
  if (running) return;
  const next = jobs.find((job) => job.status === "queued");
  if (!next) return;
  running = true;
  run(next).finally(() => {
    running = false;
    pump();
  });
}

// Tira da fila sem mexer na aula (ela foi excluída ou o vídeo foi trocado por outra coisa).
export function dropUploads(lessonId) {
  jobs.filter((job) => job.lessonId === lessonId).forEach((job) => controllers.get(job.id)?.abort());
  setJobs(jobs.filter((job) => job.lessonId !== lessonId));
}

// upload: endereço já criado no Mux (aula nova, que precisa dele para ser gravada); sem ele, a fila cria na hora de enviar.
export function enqueueUpload({ lessonId, title, file, upload = null, isNew = false, publish = false, replacedAssetId = null }) {
  dropUploads(lessonId);
  sequence += 1;
  setJobs([...jobs, { id: sequence, lessonId, title, file, upload, isNew, publish, replacedAssetId, uploaded: false, progress: 0, status: "queued", error: "" }]);
  pump();
}

// Mudanças feitas na aula enquanto o vídeo sobe (título e se publica no fim).
export function updateUpload(lessonId, changes) {
  const job = activeJobFor(lessonId);
  if (job) patchJob(job.id, changes);
}

export async function cancelUpload(id) {
  const job = findJob(id);
  if (!job) return;
  patchJob(id, { cancelled: true });
  controllers.get(id)?.abort();
  await markFailed(job);
  setJobs(jobs.filter((item) => item.id !== id));
  changed();
}

export const cancelAllUploads = () => Promise.all(jobs.filter(isUploadActive).map((job) => cancelUpload(job.id)));

export function retryUpload(id) {
  const job = findJob(id);
  if (!job || job.status !== "failed") return;
  patchJob(id, { status: "queued", error: "" });
  pump();
}

export const dismissUpload = (id) => setJobs(jobs.filter((job) => job.id !== id));
