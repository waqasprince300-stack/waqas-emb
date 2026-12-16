let pdfLibsPromise = null;

/** Dynamically import jsPDF and jspdf-autotable only when the user actually builds/downloads a PDF. */
export async function loadPdfLibs() {
  if (!pdfLibsPromise) {
    pdfLibsPromise = Promise.all([
      import(/* webpackChunkName: "jspdf" */ 'jspdf'),
      import(/* webpackChunkName: "jspdf-autotable" */ 'jspdf-autotable'),
    ])
      .then(([jspdfMod, autoTableMod]) => ({
        jsPDF: jspdfMod.jsPDF || jspdfMod.default,
        autoTable: autoTableMod.default || autoTableMod,
      }))
      .catch((err) => {
        pdfLibsPromise = null;
        throw err;
      });
  }
  return pdfLibsPromise;
}
