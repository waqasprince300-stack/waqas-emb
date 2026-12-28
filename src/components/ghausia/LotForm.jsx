import React, { useState, useMemo, useEffect, useRef } from 'react';
import Swal from 'sweetalert2';
import { FormGroup } from '../UI';
import Loader from '../Loader';
import { useApp } from '../../context/AppContext';
import { apiService } from '../../services/api';
import { NoteWithVoiceField, NoteReadOnlyBox } from '../voice/VoiceNoteControl';
import { toLocalYmd } from '../../utils/dateFilters';
import { generateSerialLotNumbers, previewSerialLotNumbers } from '../../utils/lotSerial';
import {
  getRecentPartyIds,
  getRememberedItemTypes,
  getMachineHeadConfig,
  getAllMachineHeads,
  addCustomMachineHead,
  setDefaultMachineHead,
  removeCustomMachineHead,
  BASE_MACHINE_HEADS,
} from '../../utils/lotFieldMemory';
import {
  BASE_FABRICS,
  COLOR_OPTIONS,
  STATUS_OPTIONS,
  checkIsCombinedDupatta,
  resolveItemTypeFields,
  normalizeFabric,
} from '../../utils/ghausiaHelpers';
/**
 * Manage admin written/voice note state, lazy hydration, and dirty-diff
 * serialization for a lot or its linked dupatta.
 */
function useLotPartyEditNotes({
  lotId,
  initialPartyEdit,
  fallbackAdminNotes = '',
  businessOwnerId,
  locked,
  patchLotVoiceNotes,
}) {
  const seedAdminNotes = initialPartyEdit?.adminNotes || fallbackAdminNotes || '';
  const [adminNotes, setAdminNotes] = useState(() => seedAdminNotes);
  const initialAdminNotesRef = useRef(seedAdminNotes);
  const adminNotesDirtyRef = useRef(false);
  const [adminVoiceBusy, setAdminVoiceBusy] = useState(false);
  const [adminVoiceNote, setAdminVoiceNote] = useState(() => initialPartyEdit?.adminVoiceNote || '');
  const [adminVoiceNoteDuration, setAdminVoiceNoteDuration] = useState(() =>
    Number(initialPartyEdit?.adminVoiceNoteDuration || 0)
  );
  const [adminVoiceDirty, setAdminVoiceDirty] = useState(false);
  const adminVoiceDirtyRef = useRef(false);
  const [partyVoiceNote, setPartyVoiceNote] = useState(() => initialPartyEdit?.partyVoiceNote || '');
  const [partyVoiceNoteDuration, setPartyVoiceNoteDuration] = useState(() =>
    Number(initialPartyEdit?.partyVoiceNoteDuration || 0)
  );
  const [partyNotes, setPartyNotes] = useState(() => initialPartyEdit?.notes || '');

  useEffect(() => {
    const hasPv = Boolean(initialPartyEdit?.hasPartyVoiceNote || initialPartyEdit?.partyVoiceNote);
    const hasAv = Boolean(initialPartyEdit?.hasAdminVoiceNote || initialPartyEdit?.adminVoiceNote);
    if (!lotId || ((!hasPv || initialPartyEdit?.partyVoiceNote) && (!hasAv || initialPartyEdit?.adminVoiceNote))) {
      return;
    }
    let cancelled = false;
    apiService
      .getPartyEditByLotId(lotId, {
        includeVoiceNotes: true,
        businessOwnerId: businessOwnerId || undefined,
      })
      .then((row) => {
        if (cancelled || !row) return;
        patchLotVoiceNotes?.(lotId, {
          partyVoiceNote: row.partyVoiceNote || '',
          partyVoiceNoteDuration: row.partyVoiceNoteDuration || 0,
          adminVoiceNote: row.adminVoiceNote || '',
          adminVoiceNoteDuration: row.adminVoiceNoteDuration || 0,
        });
        if (!adminNotesDirtyRef.current && row.adminNotes !== undefined) {
          const nextNotes = (row.adminNotes ?? '') || fallbackAdminNotes || '';
          initialAdminNotesRef.current = nextNotes;
          setAdminNotes(nextNotes);
        }
        if (!adminVoiceDirtyRef.current) {
          setAdminVoiceNote(row.adminVoiceNote || '');
          setAdminVoiceNoteDuration(Number(row.adminVoiceNoteDuration || 0));
        }
        if (row.notes !== undefined) {
          setPartyNotes(row.notes || '');
        }
        setPartyVoiceNote(row.partyVoiceNote || '');
        setPartyVoiceNoteDuration(Number(row.partyVoiceNoteDuration || 0));
      })
      .catch(() => { });
    return () => {
      cancelled = true;
    };
  }, [lotId, businessOwnerId]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleAdminNotesChange = (val) => {
    setAdminNotes(val);
    adminNotesDirtyRef.current = true;
  };

  const handleAdminVoiceChange = (audio, dur) => {
    setAdminVoiceNote(audio);
    setAdminVoiceNoteDuration(dur);
    adminVoiceDirtyRef.current = true;
    setAdminVoiceDirty(true);
  };

  const buildNoteMeta = () => {
    if (locked) return null;
    if (adminNotes === initialAdminNotesRef.current && !adminVoiceDirty) return null;
    return {
      adminNotes,
      ...(adminVoiceDirty ? { adminVoiceNote, adminVoiceNoteDuration } : {}),
    };
  };

  return {
    adminNotes,
    handleAdminNotesChange,
    adminVoiceBusy,
    setAdminVoiceBusy,
    adminVoiceNote,
    adminVoiceNoteDuration,
    hasAdminVoiceNote: adminVoiceDirty
      ? Boolean(adminVoiceNote)
      : Boolean(initialPartyEdit?.hasAdminVoiceNote || adminVoiceNote),
    handleAdminVoiceChange,
    partyNotes,
    partyVoiceNote,
    partyVoiceNoteDuration,
    hasPartyVoiceNote: Boolean(initialPartyEdit?.hasPartyVoiceNote || partyVoiceNote),
    buildNoteMeta,
  };
}

function LotNoteSection({
  noteState,
  label,
  pillLabel,
  partyTitle,
  partyVoiceLabel,
  placeholder,
  lockedPlaceholder,
  lotId,
  businessOwnerId,
  locked,
  containerStyle,
}) {
  return (
    <div style={containerStyle}>
      <NoteWithVoiceField
        label={label}
        roleTone="admin"
        pillLabel={pillLabel}
        lotId={lotId}
        businessOwnerId={businessOwnerId}
        isParty={false}
        textValue={noteState.adminNotes}
        onTextChange={noteState.handleAdminNotesChange}
        voiceValue={noteState.adminVoiceNote}
        hasVoiceNote={noteState.hasAdminVoiceNote}
        duration={noteState.adminVoiceNoteDuration}
        locked={locked}
        placeholder={locked ? lockedPlaceholder : placeholder}
        onVoiceChange={noteState.handleAdminVoiceChange}
        onBusyChange={noteState.setAdminVoiceBusy}
      />

      <NoteReadOnlyBox
        title={partyTitle}
        text={noteState.partyNotes}
        lotId={lotId}
        voiceSrc={noteState.partyVoiceNote}
        hasVoiceNote={noteState.hasPartyVoiceNote}
        duration={noteState.partyVoiceNoteDuration}
        voiceLabel={partyVoiceLabel}
        roleTone="party"
        businessOwnerId={businessOwnerId}
        isParty={false}
      />
    </div>
  );
}

function LotForm({
  initial,
  initialPartyEdit = null,
  initialDupattaPartyEdit = null,
  linkedDupattaStatus = '',
  linkedDupattaBilledBillNo = null,
  linkedMainBilledBillNo = null,
  onSave,
  onClose,
  parties,
  saving,
  pickWorkspaceForNewLot,
  workspaceOwnerOptions,
  defaultNewLotOwnerId,
  onJumpToLinkedLot,
  onSeparateBill,
  onDirtyChange,
}) {
  const { patchLotVoiceNotes } = useApp();
  const isLockedInOwnerBill = Boolean(initial && (initial.billedInBillNo || initial.ownerBillId));
  const isLinkedDupattaLockedInBill = Boolean(linkedDupattaBilledBillNo);
  const isLinkedMainLockedInBill = Boolean(linkedMainBilledBillNo);
  const ownerBillLockLabel = initial?.billedInBillNo
    ? `Owner Bill #${initial.billedInBillNo}${initial.billedInBookNo ? ` (Book ${initial.billedInBookNo})` : ''}`
    : 'a finalized Owner Bill';
  const rawInitialStatus = String(initial?.status || '').toLowerCase().trim();
  const isAdminNoteLocked = Boolean(
    initial && (rawInitialStatus === 'completed' || rawInitialStatus === 'received back')
  );
  const initialLinkedDupattaId =
    initial && initial.suitComponent !== 'dupatta' && initial.linkedLotId
      ? initial.linkedLotId
      : undefined;
  const rawDupattaStatus = String(linkedDupattaStatus || '').toLowerCase().trim();
  const isDupattaAdminNoteLocked = Boolean(
    initialLinkedDupattaId &&
    (rawDupattaStatus === 'completed' || rawDupattaStatus === 'received back')
  );

  const mainNotes = useLotPartyEditNotes({
    lotId: initial?.id || initial?._id,
    initialPartyEdit,
    businessOwnerId: initial?.businessOwnerId,
    locked: isAdminNoteLocked,
    patchLotVoiceNotes,
  });
  const dupattaNotes = useLotPartyEditNotes({
    lotId: initialLinkedDupattaId,
    initialPartyEdit: initialDupattaPartyEdit,
    fallbackAdminNotes: initial?.dupattaDetails?.description || '',
    businessOwnerId: initial?.businessOwnerId,
    locked: isDupattaAdminNoteLocked,
    patchLotVoiceNotes,
  });
  const blank = {
    lotNumber: '',
    lotNo: '',
    designNo: '',
    description: '',
    itemType: 'Lawn',
    fabric: 'Lawn',
    customFabric: '',
    colors: 0,
    quantity: '',
    pieces: '',
    unit: 'pieces',
    rate: '',
    billAmount: '',
    //  totalAmount: '',
    //  notes: '',
    allotDate: toLocalYmd(),
    partyId: '',
    partyName: '',
    status: 'pending',
    dispatchDate: '',
    receivedBackDate: '',
    saveBusinessOwnerId: defaultNewLotOwnerId || '',
    suitType: '2-piece',
    isRework: false,
    ownerBillingChoice: 'separate',
    dupattaDetails: { partyId: '', partyName: '', description: '', itemType: '', customFabric: '', fabric: '', quantity: '', billAmount: '' },
  };
  const itemTypeOptions = useMemo(() => {
    const memory = getRememberedItemTypes();

    const cleaned = [];
    const seen = new Set(BASE_FABRICS.map(f => f.toLowerCase()));

    for (const t of memory) {
      const mapped = normalizeFabric(t);
      const mappedLower = mapped.toLowerCase();

      if (!seen.has(mappedLower)) {
        seen.add(mappedLower);
        cleaned.push(mapped);
      }
    }

    return [...BASE_FABRICS, ...cleaned];
  }, []);

  const [headConfig, setHeadConfig] = useState(() => getMachineHeadConfig());
  const [headList, setHeadList] = useState(() => getAllMachineHeads());
  const [selectedHead, setSelectedHead] = useState(() => {
    const cfg = getMachineHeadConfig();
    if (initial?.colors > 0 && initial?.pieces > 0) {
      const inferred = Math.round(Number(initial.pieces) / Number(initial.colors));
      if (inferred > 0) return inferred;
    }
    return cfg.defaultHead;
  });
  const [customHeadInput, setCustomHeadInput] = useState('');
  const [showHeadAdd, setShowHeadAdd] = useState(false);

  const [form, setForm] = useState(() => {
    if (!initial) return blank;
    const typeFields = resolveItemTypeFields(initial);
    return {
      ...blank,
      ...initial,
      lotNumber: initial.lotNumber || initial.lotNo || '',
      lotNo: initial.lotNo || initial.lotNumber || '',
      ...typeFields,
      fabric: typeFields.itemType === '__custom' ? typeFields.customFabric : typeFields.itemType,
      pieces: initial.pieces ?? initial.quantity ?? '',
      partyId:
        initial.partyId ||
        parties.find((p) => p.name === (initial.partyName || initial.party))?.id ||
        '',
      partyName: parties.find((p) => p.id === initial.partyId)?.name || initial.partyName || '',
      saveBusinessOwnerId:
        initial.businessOwnerId != null && initial.businessOwnerId !== ''
          ? String(initial.businessOwnerId)
          : defaultNewLotOwnerId || '',
      suitType: initial.suitType || '2-piece',
      isRework: initial.isRework || false,
      ownerBillingChoice: initial.ownerBillingChoice || 'separate',
      dupattaDetails: initial.dupattaDetails
        ? {
          partyId: '',
          partyName: '',
          rate: '',
          customFabric: '',
          billAmount: '',
          ...initial.dupattaDetails,
          itemType:
            initial.dupattaDetails.itemType ||
            initial.dupattaDetails.fabric ||
            '',
          fabric:
            initial.dupattaDetails.fabric ||
            initial.dupattaDetails.itemType ||
            '',
          quantity: initial.dupattaDetails.quantity ?? '',
          description: initial.dupattaDetails.description || '',
        }
        : {
          partyId: '',
          partyName: '',
          description: '',
          rate: '',
          fabric: '',
          itemType: '',
          customFabric: '',
          quantity: '',
          billAmount: '',
        },
    };
  });
  const [errors, setErrors] = useState({});
  const isNewLot = !initial;
  const [moveToBusinessOwnerId, setMoveToBusinessOwnerId] = useState('');
  const [lotCreationMode, setLotCreationMode] = useState('single');
  const [mergedDupattaAmount, setMergedDupattaAmount] = useState(0);
  const [manualLotNumbersRaw, setManualLotNumbersRaw] = useState('');
  const [bulkCount, setBulkCount] = useState(5);
  const initialFormSnapshotRef = useRef(null);

  const formDirtySnapshot = useMemo(() => {
    try {
      return JSON.stringify({
        form,
        lotCreationMode,
        bulkCount,
        manualLotNumbersRaw,
        moveToBusinessOwnerId,
      });
    } catch {
      return '';
    }
  }, [form, lotCreationMode, bulkCount, manualLotNumbersRaw, moveToBusinessOwnerId]);

  if (initialFormSnapshotRef.current === null && formDirtySnapshot) {
    initialFormSnapshotRef.current = formDirtySnapshot;
  }

  const isNoteDirty = Boolean(
    mainNotes.buildNoteMeta() !== null ||
      dupattaNotes.buildNoteMeta() !== null
  );
  const isFormDirty =
    Boolean(
      initialFormSnapshotRef.current &&
        formDirtySnapshot !== initialFormSnapshotRef.current
    ) || isNoteDirty;

  useEffect(() => {
    onDirtyChange?.(isFormDirty);
  }, [isFormDirty, onDirtyChange]);

  useEffect(() => {
    if (!isFormDirty || saving) return undefined;
    const handleBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isFormDirty, saving]);

  const updateBulkCount = (delta) => {
    setBulkCount((prev) => {
      const cur = Number(prev) || 2;
      return Math.max(2, Math.min(100, cur + delta));
    });
    setErrors((errs) => (errs.bulkCount ? { ...errs, bulkCount: null } : errs));
  };

  const setPresetBulkCount = (val) => {
    setBulkCount(val);
    setErrors((errs) => (errs.bulkCount ? { ...errs, bulkCount: null } : errs));
  };

  const currentWorkspaceOwner = useMemo(() => {
    const id =
      initial?.businessOwnerId != null && initial.businessOwnerId !== ''
        ? String(initial.businessOwnerId)
        : String(form.saveBusinessOwnerId || '');
    return (workspaceOwnerOptions || []).find((o) => String(o.id || o._id) === id);
  }, [workspaceOwnerOptions, initial?.businessOwnerId, form.saveBusinessOwnerId]);

  const targetWorkspaceOwner = useMemo(() => {
    if (!moveToBusinessOwnerId) return null;
    return (workspaceOwnerOptions || []).find(
      (o) => String(o.id || o._id) === String(moveToBusinessOwnerId)
    );
  }, [workspaceOwnerOptions, moveToBusinessOwnerId]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const selectHead = (headCount) => {
    const h = Math.round(Number(headCount));
    if (!h || h < 1) return;
    setSelectedHead(h);
    setForm((f) => ({
      ...f,
      pieces: f.colors > 0 ? String(Number(f.colors) * h) : f.pieces,
    }));
  };

  const setColorsAndPieces = (colorsVal) => {
    const c = Number(colorsVal);
    setForm((f) => ({
      ...f,
      colors: c,
      pieces: c > 0 ? String(c * selectedHead) : '',
    }));
  };

  const addCustomHead = () => {
    const n = Math.round(Number(customHeadInput));
    if (!n || n < 1) return;
    const cfg = addCustomMachineHead(n);
    setHeadConfig(cfg);
    setHeadList(getAllMachineHeads());
    selectHead(n);
    setCustomHeadInput('');
  };

  const makeDefaultHead = (headCount) => {
    const cfg = setDefaultMachineHead(headCount);
    setHeadConfig(cfg);
    selectHead(headCount);
  };

  const removeCustomHead = (headCount) => {
    const cfg = removeCustomMachineHead(headCount);
    setHeadConfig(cfg);
    setHeadList(getAllMachineHeads());
    if (selectedHead === headCount) {
      selectHead(cfg.defaultHead);
    }
  };

  const bulkLotNumbers = useMemo(() => {
    if (!isNewLot || lotCreationMode === 'single') return null;
    if (lotCreationMode === 'bulk_serial') {
      return generateSerialLotNumbers(form.lotNumber, bulkCount);
    }
    if (lotCreationMode === 'bulk_manual') {
      const parts = manualLotNumbersRaw.split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
      // Deduplicate while preserving order
      const unique = [...new Set(parts)];
      return unique.length > 0 ? unique : null;
    }
    return null;
  }, [isNewLot, lotCreationMode, form.lotNumber, bulkCount, manualLotNumbersRaw]);

  const manualDuplicateCount = useMemo(() => {
    if (lotCreationMode !== 'bulk_manual') return 0;
    const parts = manualLotNumbersRaw.split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
    return parts.length - new Set(parts).size;
  }, [lotCreationMode, manualLotNumbersRaw]);

  const { recentParties, otherParties } = useMemo(() => {
    const recentIds = getRecentPartyIds();
    const recent = [];
    const others = [];
    for (const p of parties) {
      if (recentIds.includes(String(p.id))) recent.push(p);
      else others.push(p);
    }
    recent.sort((a, b) => recentIds.indexOf(String(a.id)) - recentIds.indexOf(String(b.id)));
    return { recentParties: recent, otherParties: others };
  }, [parties]);

  const validate = () => {
    const newErrors = {};
    if (!form.designNo.trim()) newErrors.designNo = 'Design Number is required';
    if (pickWorkspaceForNewLot && !String(form.saveBusinessOwnerId || '').trim()) {
      newErrors.saveBusinessOwnerId = 'Select a business collection for this lot';
    }
    if (isNewLot && lotCreationMode === 'bulk_serial') {
      const count = Number(bulkCount);
      if (!Number.isFinite(count) || count < 2 || count > 100) {
        newErrors.bulkCount = 'Enter 2-100 lots';
      } else if (!form.lotNumber.trim()) {
        newErrors.lotNumber = 'Enter a starting lot number (e.g. L-10)';
      } else if (!bulkLotNumbers) {
        newErrors.lotNumber = 'Lot number must end in digits for serial generation (e.g. L-10)';
      }
    } else if (isNewLot && lotCreationMode === 'bulk_manual') {
      if (!bulkLotNumbers || bulkLotNumbers.length < 1) {
        newErrors.manualLotNumbersRaw = 'Enter at least one lot number';
      }
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const saveOwnerForPayload = pickWorkspaceForNewLot
    ? String(form.saveBusinessOwnerId || '').trim()
    : initial?.businessOwnerId
      ? String(initial.businessOwnerId)
      : String(defaultNewLotOwnerId || '').trim();

  const handleSave = async () => {
    if (!validate()) return;

    const lotNumber = (form.lotNumber || form.lotNo || '').trim();
    // Only prompt "Save without lot number?" for single mode.
    // In serial/manual mode, the lot numbers come from bulkLotNumbers, not form.lotNumber.
    if (lotCreationMode === 'single' && !lotNumber) {
      const confirm = await Swal.fire({
        title: 'Save without Lot Number?',
        text: 'You have not entered a lot number. Are you sure you want to save this work as unnumbered?',
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: 'var(--purple, #4f46e5)',
        cancelButtonColor: 'var(--text-muted, #94a3b8)',
        confirmButtonText: 'Yes, save without number',
        cancelButtonText: 'Cancel'
      });
      if (!confirm.isConfirmed) return;
    }

    const quantityValue = Number(form.pieces || 0);
    const finalType = form.itemType === '__custom' ? form.customFabric : form.itemType;
    let finalDupattaDetails = form.dupattaDetails;
    if (form.suitType === '3-piece') {
      const selectedItemType =
        form.dupattaDetails.itemType || form.dupattaDetails.fabric || '';
      const dFinalType =
        selectedItemType === '__custom'
          ? form.dupattaDetails.customFabric
          : selectedItemType;
      const rawDQty = form.dupattaDetails.quantity;
      const resolvedDQty =
        rawDQty !== '' && rawDQty != null ? String(rawDQty) : String(quantityValue);
      finalDupattaDetails = {
        ...form.dupattaDetails,
        description: isDupattaAdminNoteLocked
          ? (initial?.dupattaDetails?.description || '')
          : (dupattaNotes.adminNotes || ''),
        fabric: dFinalType,
        itemType: dFinalType,
        quantity: resolvedDQty,
      };
    }

    const selectedParty = parties.find((p) => p.id === form.partyId);
    const partyName = selectedParty?.name || form.partyName || '';
    const partyId = form.partyId || '';

    let syncMainLotPieces = false;
    if (initial && (initial.suitType === '3-piece' || form.suitType === '3-piece')) {
      const initialPieces = Number(initial.quantity || initial.pieces || 0);
      if (quantityValue !== initialPieces) {
        if (initial.suitComponent === 'main' || !initial.suitComponent) {
          const dQty = Number(finalDupattaDetails.quantity || 0);
          if (dQty !== quantityValue && form.suitType === '3-piece') {
            const res = await Swal.fire({
              title: 'Sync Dupatta Pieces?',
              text: `You changed the Main lot pieces to ${quantityValue}. Do you want to automatically update the Dupatta lot pieces to ${quantityValue} as well?`,
              icon: 'question',
              showCancelButton: true,
              confirmButtonText: 'Yes, update Dupatta too',
              cancelButtonText: 'No, leave it as is'
            });
            if (res.isConfirmed) {
              finalDupattaDetails.quantity = String(quantityValue);
            }
          }
        } else if (initial.suitComponent === 'dupatta') {
          const res = await Swal.fire({
            title: 'Sync Main Lot Pieces?',
            text: `You changed the Dupatta pieces to ${quantityValue}. Do you want to automatically update the Main lot pieces to ${quantityValue} as well?`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: 'Yes, update Main lot too',
            cancelButtonText: 'No, leave it as is'
          });
          if (res.isConfirmed) {
            syncMainLotPieces = true;
          }
        }
      }
    }

    const _adminNoteMeta = mainNotes.buildNoteMeta();
    const _dupattaAdminNoteMeta =
      form.suitType === '3-piece' && (!initial || initial.suitComponent !== 'dupatta')
        ? dupattaNotes.buildNoteMeta()
        : null;

    // Strip form-only and server-managed fields so editing a completed/billed lot never leaks internal state
    const {
      manualLotNumbersRaw: _stripManual,
      lotCreationMode: _stripMode,
      _id: _stripMongoId,
      id: _stripId,
      __v: _stripV,
      userId: _stripUserId,
      businessOwnerId: _stripBizId,
      createdAt: _stripCreatedAt,
      updatedAt: _stripUpdatedAt,
      ownerBillId: _stripOwnerBillId,
      billedInBillNo: _stripBilledInBillNo,
      billedInBookNo: _stripBilledInBookNo,
      dispatchedAt: _stripDispatchedAt,
      completionApprovedAt: _stripCompletionApprovedAt,
      pendingReviewSubmittedAt: _stripPendingReviewSubmittedAt,
      rejectedDate: _stripRejectedDate,
      embeddedWorkspaceName: _stripEmbeddedWs,
      hasAdminVoiceNote: _stripHasAdminVoice,
      hasPartyVoiceNote: _stripHasPartyVoice,
      adminNotes: _stripAdminNotes,
      ...cleanForm
    } = form;
    const basePayload = {
      ...cleanForm,
      saveBusinessOwnerId: saveOwnerForPayload,
      fabric: finalType,
      itemType: finalType,
      quantity: quantityValue,
      pieces: quantityValue,
      rate: Number(form.rate ?? initial?.rate ?? 0),
      billAmount: Number(form.billAmount || 0),
      unit: form.unit || 'pieces',
      partyId,
      partyName,
      machineHead: selectedHead,
      suitType: form.suitType,
      isRework: form.isRework,
      ...(form.suitType === '3-piece'
        ? {
          dupattaDetails: finalDupattaDetails,
          ownerBillingChoice: form.ownerBillingChoice,
        }
        : {}),
      ...(syncMainLotPieces ? { syncMainLotPieces } : {}),
      ...(moveToBusinessOwnerId ? { moveToBusinessOwnerId } : {}),
      ...(_adminNoteMeta ? { _adminNoteMeta } : {}),
      ...(_dupattaAdminNoteMeta ? { _dupattaAdminNoteMeta } : {}),
    };

    if (isNewLot && lotCreationMode !== 'single' && bulkLotNumbers && bulkLotNumbers.length > 0) {
      if (bulkLotNumbers.length === 1) {
        await onSave({
          ...basePayload,
          lotNumber: bulkLotNumbers[0],
          lotNo: bulkLotNumbers[0],
        });
        return;
      }
      await onSave({
        ...basePayload,
        status: partyId ? (form.status || 'pending') : 'pending',
        bulkLotNumbers,
      });
      return;
    }

    await onSave({
      ...basePayload,
      lotNumber,
      lotNo: lotNumber,
    });
  };

  const saveButtonLabel = (() => {
    if (saving) return 'Saving...';
    if (isNewLot && lotCreationMode !== 'single' && bulkLotNumbers && bulkLotNumbers.length >= 1) {
      return `Save ${bulkLotNumbers.length} lot${bulkLotNumbers.length > 1 ? 's' : ''}`;
    }
    return 'Save Lot';
  })();

  const compactToolbar = (
    <div
      style={{
        marginBottom: 10,
        paddingBottom: 8,
        borderBottom: '1px solid var(--primary-bg, #f1f5f9)',
        display: 'flex',
        flexWrap: 'wrap',
        gap: '6px 10px',
        alignItems: 'center',
        fontSize: 12,
      }}
    >
      <span style={{ fontWeight: 700, color: 'var(--text-muted, #94a3b8)' }}>Head</span>
      {headList.map((h) => {
        const active = selectedHead === h;
        const isDefault = headConfig.defaultHead === h;
        return (
          <button
            key={h}
            type="button"
            title={isDefault ? 'Default head' : `Use ${h} heads per color`}
            onClick={() => selectHead(h)}
            style={{
              padding: '3px 9px',
              borderRadius: 6,
              border: active ? '1px solid var(--purple, #4f46e5)' : '1px solid var(--border, #e2e8f0)',
              background: active ? 'var(--primary-bg, #eef2ff)' : 'var(--card-bg, #fff)',
              color: active ? 'var(--primary, #3730a3)' : 'var(--text-secondary, #475569)',
              fontWeight: active ? 800 : 600,
              fontSize: 12,
              cursor: 'pointer',
              lineHeight: 1.3,
            }}
          >
            {h}
            {isDefault ? '*' : ''}
          </button>
        );
      })}
      <button
        type="button"
        title="Add custom head"
        onClick={() => setShowHeadAdd((v) => !v)}
        style={{
          padding: '3px 8px',
          borderRadius: 6,
          border: '1px dashed var(--border, #cbd5e1)',
          background: 'var(--card-bg, #fff)',
          color: 'var(--text-muted, #64748b)',
          fontSize: 12,
          fontWeight: 700,
          cursor: 'pointer',
        }}
      >
        +
      </button>
      {showHeadAdd ? (
        <>
          <input
            type="number"
            min={1}
            value={customHeadInput}
            onChange={(e) => setCustomHeadInput(e.target.value)}
            placeholder="#"
            style={{
              width: 48,
              padding: '3px 6px',
              fontSize: 12,
              borderRadius: 6,
              border: '1px solid var(--border, #e2e8f0)',
            }}
          />
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ padding: '2px 8px', fontSize: 11 }}
            onClick={addCustomHead}
          >
            Add
          </button>
          {selectedHead !== headConfig.defaultHead ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: '2px 8px', fontSize: 11 }}
              title={`Set ${selectedHead} as default`}
              onClick={() => makeDefaultHead(selectedHead)}
            >
              Default {selectedHead}
            </button>
          ) : null}
          {!BASE_MACHINE_HEADS.includes(selectedHead) ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: '2px 8px', fontSize: 11, color: 'var(--danger, #dc2626)' }}
              title={`Delete custom head ${selectedHead}`}
              onClick={() => removeCustomHead(selectedHead)}
            >
              Delete {selectedHead}
            </button>
          ) : null}
        </>
      ) : null}

      {isNewLot ? (
        <>
          <span style={{ color: 'var(--border, #e2e8f0)', userSelect: 'none' }}>|</span>
          {/* Serial lots toggle — primary bulk action */}
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              cursor: 'pointer',
              color: lotCreationMode === 'bulk_serial' ? 'var(--purple, #4f46e5)' : 'var(--text-secondary, #475569)',
              fontWeight: 600,
              fontSize: 12,
              transition: 'color 0.15s',
            }}
          >
            <input
              type="checkbox"
              checked={lotCreationMode === 'bulk_serial'}
              onChange={(e) => setLotCreationMode(e.target.checked ? 'bulk_serial' : 'single')}
              style={{ width: 14, height: 14, accentColor: 'var(--purple, #4f46e5)' }}
            />
            Serial lots
          </label>
          {lotCreationMode === 'bulk_serial' ? (
            <>
              {/* Stepper with - and + */}
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  borderRadius: 6,
                  border: errors.bulkCount
                    ? '1px solid var(--danger, #dc2626)'
                    : '1px solid var(--border, #cbd5e1)',
                  background: 'var(--card-bg, #fff)',
                  overflow: 'hidden',
                  height: 26,
                  verticalAlign: 'middle',
                }}
              >
                <button
                  type="button"
                  onClick={() => updateBulkCount(-1)}
                  disabled={Number(bulkCount) <= 2}
                  title="Kam karein (-1)"
                  style={{
                    width: 26,
                    height: 26,
                    border: 'none',
                    borderRight: '1px solid var(--border, #e2e8f0)',
                    background: 'var(--primary-bg, #f8fafc)',
                    color: Number(bulkCount) <= 2 ? 'var(--text-muted, #94a3b8)' : 'var(--text-primary, #0f172a)',
                    fontSize: 15,
                    fontWeight: 700,
                    cursor: Number(bulkCount) <= 2 ? 'not-allowed' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    userSelect: 'none',
                    padding: 0,
                    lineHeight: 1,
                  }}
                >
                  −
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={bulkCount}
                  onChange={(e) => {
                    const v = e.target.value.replace(/\D/g, '');
                    if (v === '') setBulkCount('');
                    else {
                      const n = parseInt(v, 10);
                      if (!isNaN(n)) setBulkCount(Math.min(100, n));
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      updateBulkCount(1);
                    } else if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      updateBulkCount(-1);
                    }
                  }}
                  onBlur={() => {
                    const n = Number(bulkCount);
                    if (!n || n < 2) setBulkCount(2);
                    else if (n > 100) setBulkCount(100);
                  }}
                  title="Lots tadad (2 - 100)"
                  style={{
                    width: 36,
                    height: 26,
                    border: 'none',
                    background: 'var(--card-bg, #fff)',
                    color: 'var(--text-primary, #0f172a)',
                    fontSize: 13,
                    fontWeight: 800,
                    textAlign: 'center',
                    outline: 'none',
                    padding: 0,
                  }}
                />
                <button
                  type="button"
                  onClick={() => updateBulkCount(1)}
                  disabled={Number(bulkCount) >= 100}
                  title="Ziada karein (+1)"
                  style={{
                    width: 26,
                    height: 26,
                    border: 'none',
                    borderLeft: '1px solid var(--border, #e2e8f0)',
                    background: 'var(--primary-bg, #f8fafc)',
                    color: Number(bulkCount) >= 100 ? 'var(--text-muted, #94a3b8)' : 'var(--text-primary, #0f172a)',
                    fontSize: 15,
                    fontWeight: 700,
                    cursor: Number(bulkCount) >= 100 ? 'not-allowed' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    userSelect: 'none',
                    padding: 0,
                    lineHeight: 1,
                  }}
                >
                  +
                </button>
              </div>

              {/* Quick Preset Pills */}
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                {[2, 3, 5, 10, 20].map((preset) => {
                  const isSelected = Number(bulkCount) === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setPresetBulkCount(preset)}
                      title={`${preset} lots set karein`}
                      style={{
                        padding: '3px 8px',
                        borderRadius: 6,
                        border: isSelected
                          ? '1px solid var(--purple, #4f46e5)'
                          : '1px solid var(--border, #e2e8f0)',
                        background: isSelected
                          ? 'var(--primary-bg, #eef2ff)'
                          : 'var(--card-bg, #fff)',
                        color: isSelected
                          ? 'var(--primary, #3730a3)'
                          : 'var(--text-secondary, #475569)',
                        fontWeight: isSelected ? 800 : 600,
                        fontSize: 12,
                        cursor: 'pointer',
                        lineHeight: 1.3,
                        userSelect: 'none',
                        transition: 'all 0.15s',
                      }}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>

              {bulkLotNumbers && bulkLotNumbers.length > 1 ? (
                <span
                  title={bulkLotNumbers.join(', ')}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    color: 'var(--primary, #3730a3)',
                    background: 'var(--primary-bg, #eef2ff)',
                    border: '1px solid var(--border, #c7d2fe)',
                    fontSize: 11,
                    fontWeight: 600,
                    padding: '2px 8px',
                    borderRadius: 6,
                    maxWidth: 220,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <strong style={{ color: 'var(--purple, #4f46e5)' }}>{bulkLotNumbers.length}:</strong>{' '}
                  {previewSerialLotNumbers(bulkLotNumbers, 3)}
                </span>
              ) : null}
              {errors.bulkCount ? (
                <span style={{ color: 'var(--danger, #dc2626)', fontSize: 11 }}>{errors.bulkCount}</span>
              ) : null}
            </>
          ) : null}
          {/* Manual list — subtle secondary link */}
          {lotCreationMode !== 'bulk_manual' ? (
            <button
              type="button"
              onClick={() => setLotCreationMode('bulk_manual')}
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--text-muted, #94a3b8)',
                fontSize: 11,
                cursor: 'pointer',
                textDecoration: 'underline',
                textUnderlineOffset: 2,
                padding: 0,
                marginLeft: 'auto',
                transition: 'color 0.15s',
              }}
              onMouseEnter={(e) => { e.target.style.color = 'var(--purple, #4f46e5)'; }}
              onMouseLeave={(e) => { e.target.style.color = 'var(--text-muted, #94a3b8)'; }}
              title="Enter lot numbers manually (comma separated)"
            >
              ✎ Manual list
            </button>
          ) : (
            <>
              <span style={{
                display: 'inline-flex', alignItems: 'center', gap: 4,
                background: 'var(--purple-bg, #eef2ff)', color: 'var(--purple, #4f46e5)',
                fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 10,
              }}>
                ✎ Manual list
                <button
                  type="button"
                  onClick={() => { setLotCreationMode('single'); setManualLotNumbersRaw(''); }}
                  style={{
                    background: 'none', border: 'none', cursor: 'pointer',
                    color: 'var(--text-muted, #94a3b8)', fontSize: 13, padding: '0 0 0 2px', lineHeight: 1,
                  }}
                  title="Exit manual mode"
                >×</button>
              </span>
              {bulkLotNumbers && bulkLotNumbers.length > 0 ? (
                <span style={{ color: 'var(--text-muted, #94a3b8)', fontSize: 11 }}>
                  {bulkLotNumbers.length} lot{bulkLotNumbers.length > 1 ? 's' : ''}
                  {manualDuplicateCount > 0 ? (
                    <span style={{ color: 'var(--warning, #b45309)', marginLeft: 4 }}>
                      ({manualDuplicateCount} duplicate{manualDuplicateCount > 1 ? 's' : ''} removed)
                    </span>
                  ) : null}
                </span>
              ) : null}
            </>
          )}
        </>
      ) : null}
      {/* Linked Lot Navigation button aligned to far right */}
      {!isNewLot && form.linkedLotId && (
        <button
          type="button"
          className="btn btn-ghost btn-sm lot-view-linked-btn"
          style={{
            marginLeft: 'auto',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            color: 'var(--purple, #4f46e5)',
            fontWeight: 600,
            background: 'var(--primary-bg, #eef2ff)',
            height: 26,
            padding: '2px 10px',
            fontSize: 12,
            borderRadius: 6,
            whiteSpace: 'nowrap',
          }}
          onClick={() => onJumpToLinkedLot && onJumpToLinkedLot(form.linkedLotId)}
        >
          {form.suitComponent === 'dupatta' ? '🔗 View Main Lot' : '🔗 View Dupatta'}
        </button>
      )}
    </div>
  );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void handleSave();
      }}
    >
      {compactToolbar}

      {(isLockedInOwnerBill || isLinkedDupattaLockedInBill || isLinkedMainLockedInBill) && (
        <div
          style={{
            marginBottom: 12,
            padding: '8px 12px',
            borderRadius: 8,
            background: 'rgba(37, 99, 235, 0.1)',
            border: '1px solid rgba(59, 130, 246, 0.35)',
            color: 'var(--text-primary)',
            fontSize: 12,
            lineHeight: 1.45,
          }}
        >
          {isLockedInOwnerBill ? (
            <span>
              🧾 Yeh lot <strong>{ownerBillLockLabel}</strong> mein finalized hai — Status, Workspace, aur Owner Bill Amount locked hain. Tabdeeli ke liye mutaliqa Owner Bill edit karein.
            </span>
          ) : isLinkedDupattaLockedInBill ? (
            <span>
              🧾 Linked Dupatta <strong>Owner Bill #{linkedDupattaBilledBillNo}</strong> mein finalized hai — Dupatta Owner Bill, Suit Type downgrade, aur Workspace transfer locked hain.
            </span>
          ) : (
            <span>
              🧾 Linked Main Lot <strong>Owner Bill #{linkedMainBilledBillNo}</strong> mein finalized hai — Combined/Separate billing aur Workspace transfer locked hain.
            </span>
          )}
        </div>
      )}

      {/* Suit Type & Rework Controls + Transfer Workspace */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
        {(!initial || initial.suitComponent !== 'dupatta') && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {['2-piece', '3-piece', 'dupatta-only'].map(type => {
              const suitLocked =
                (isLockedInOwnerBill || isLinkedDupattaLockedInBill) &&
                form.suitType === '3-piece' &&
                type !== '3-piece';
              return (
                <button
                  key={type}
                  type="button"
                  disabled={suitLocked}
                  title={suitLocked ? 'Billed 3-piece lot ko 2-piece nahi kiya ja sakta' : undefined}
                  onClick={() => !suitLocked && set('suitType', type)}
                  style={{
                    flex: '1 1 88px',
                    padding: '8px 4px',
                    borderRadius: '8px',
                    border: form.suitType === type ? '2px solid var(--purple, #4f46e5)' : '1px solid var(--border, #e2e8f0)',
                    backgroundColor: form.suitType === type ? 'var(--primary-bg, #eef2ff)' : 'transparent',
                    color: form.suitType === type ? 'var(--primary, #3730a3)' : 'var(--text-secondary, #475569)',
                    fontWeight: form.suitType === type ? '600' : '400',
                    cursor: suitLocked ? 'not-allowed' : 'pointer',
                    opacity: suitLocked ? 0.55 : 1,
                    fontSize: '13px',
                    transition: 'all 0.2s'
                  }}
                >
                  {type === '2-piece' ? '2-Piece' : type === '3-piece' ? '3-Piece' : 'Dupatta Only'}
                </button>
              );
            })}
          </div>
        )}

        {/* Bottom row: Rework checkbox on left, Transfer Workspace on right */}
        <div className="lot-rework-row" style={{ minHeight: 28 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--text-secondary, #475569)', fontWeight: 600, cursor: 'pointer', userSelect: 'none' }}>
            <input
              type="checkbox"
              checked={form.isRework}
              onChange={(e) => set('isRework', e.target.checked)}
              style={{ width: 16, height: 16, accentColor: 'var(--warning, #b45309)' }}
              disabled={!isNewLot && initial?.suitComponent === 'dupatta' && initial?.linkedLotId}
            />
            Mark as Rework / Claim
          </label>

          {!isNewLot && workspaceOwnerOptions && workspaceOwnerOptions.length > 1 && (
            <div className="lot-transfer-workspace">
              <span
                style={{ fontWeight: 600, color: 'var(--text-secondary, #475569)', fontSize: 11, whiteSpace: 'nowrap' }}
                title="Is lot ko kisi doosray Business Account / Workspace mein shift karein"
              >
                Transfer Workspace:
              </span>
              <select
                className="form-select lot-transfer-select"
                disabled={isLockedInOwnerBill || isLinkedDupattaLockedInBill || isLinkedMainLockedInBill}
                value={moveToBusinessOwnerId}
                onChange={(e) => setMoveToBusinessOwnerId(e.target.value)}
                title="Agar yeh lot kisi doosri workspace / factory khata mein shift karni ho"
                style={{
                  padding: '2px 24px 2px 8px',
                  fontSize: 11,
                  height: 28,
                  minHeight: 28,
                  fontWeight: 600,
                  maxWidth: 220,
                  ...(moveToBusinessOwnerId
                    ? {
                      borderColor: 'var(--warning, #f59e0b)',
                      background: 'var(--warning-bg, #fffbeb)',
                      color: 'var(--warning, #b45309)',
                    }
                    : {}),
                }}
              >
                <option value="">
                  {currentWorkspaceOwner?.name
                    ? `Current (${currentWorkspaceOwner.name})`
                    : 'Current Workspace'}
                </option>
                {(workspaceOwnerOptions || [])
                  .filter(
                    (o) =>
                      String(o.id || o._id) !==
                      String(initial?.businessOwnerId || form.saveBusinessOwnerId || '')
                  )
                  .map((o) => (
                    <option key={o.id || o._id} value={String(o.id || o._id)}>
                      Shift to: {o.name}
                    </option>
                  ))}
              </select>
            </div>
          )}
        </div>

        {moveToBusinessOwnerId && targetWorkspaceOwner && (
          <div style={{ fontSize: 11, color: 'var(--warning, #b45309)', fontWeight: 600, textAlign: 'right', marginTop: -4 }}>
            ⚠ Yeh lot &ldquo;{targetWorkspaceOwner.name}&rdquo; workspace mein shift ho jayegi.
          </div>
        )}
      </div>

      {pickWorkspaceForNewLot && (
        <FormGroup label="Business collection *" style={{ marginBottom: 16 }}>
          <select
            className={`form-select${errors.saveBusinessOwnerId ? ' input-error' : ''}`}
            value={form.saveBusinessOwnerId}
            onChange={(e) => set('saveBusinessOwnerId', e.target.value)}
          >
            <option value="">— Select collection —</option>
            {(workspaceOwnerOptions || []).map((o) => (
              <option key={o.id || o._id} value={String(o.id || o._id)}>
                {o.name}
              </option>
            ))}
          </select>
          {errors.saveBusinessOwnerId && (
            <span style={{ color: 'var(--danger, #dc2626)', fontSize: 11, marginTop: 3, display: 'block' }}>
              {errors.saveBusinessOwnerId}
            </span>
          )}
        </FormGroup>
      )}

      <div className="grid-2">
        <FormGroup label={
          isNewLot && lotCreationMode === 'bulk_serial'
            ? 'Starting lot number'
            : isNewLot && lotCreationMode === 'bulk_manual'
              ? 'Lot Numbers'
              : 'Lot Number'
        }>
          {isNewLot && lotCreationMode === 'bulk_manual' ? (
            <>
              <textarea
                className={`form-input${errors.manualLotNumbersRaw ? ' input-error' : ''}`}
                value={manualLotNumbersRaw}
                onChange={(e) => setManualLotNumbersRaw(e.target.value)}
                placeholder={'Enter lot numbers separated by commas or new lines:\nL-10, L-12, F-40\nor one per line'}
                rows={3}
                style={{ resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.5 }}
              />
              {errors.manualLotNumbersRaw && (
                <span style={{ color: 'var(--danger, #dc2626)', fontSize: 11, marginTop: 3, display: 'block' }}>
                  {errors.manualLotNumbersRaw}
                </span>
              )}
            </>
          ) : (
            <>
              <input
                className={`form-input${errors.lotNumber ? ' input-error' : ''}`}
                value={form.lotNumber}
                onChange={(e) => {
                  const v = e.target.value;
                  set('lotNumber', v);
                  set('lotNo', v);
                }}
                placeholder={isNewLot && lotCreationMode === 'bulk_serial' ? 'e.g. L-10 (serials from here)' : 'e.g. L-10 (Leave blank if unnumbered)'}
                autoComplete="off"
                disabled={!isNewLot && initial?.suitComponent === 'dupatta' && initial?.linkedLotId}
              />
              {isNewLot && lotCreationMode === 'bulk_serial' && bulkLotNumbers && bulkLotNumbers.length > 1 && (
                <span style={{ fontSize: 11, color: 'var(--purple, #4f46e5)', display: 'block', marginTop: 4, fontWeight: 600 }}>
                  ✓ {bulkLotNumbers.length} lots banenge: {bulkLotNumbers.join(', ')}
                </span>
              )}
              {!isNewLot && initial?.suitComponent === 'dupatta' && initial?.linkedLotId && (
                <span style={{ fontSize: 11, color: 'var(--text-muted, #64748b)', display: 'block', marginTop: 4 }}>
                  Edit from the Main Lot to change the suit&apos;s Lot Number.
                </span>
              )}
            </>
          )}
        </FormGroup>
        <FormGroup label="Design Number *">
          <input
            className={`form-input${errors.designNo ? ' input-error' : ''}`}
            value={form.designNo}
            onChange={(e) => set('designNo', e.target.value)}
            placeholder="e.g. D-101"
            autoComplete="off"
            spellCheck={false}
            disabled={!isNewLot && initial?.suitComponent === 'dupatta' && initial?.linkedLotId}
          />
          {errors.designNo && (
            <span style={{ color: 'var(--danger, #dc2626)', fontSize: 11, marginTop: 3, display: 'block' }}>
              {errors.designNo}
            </span>
          )}
        </FormGroup>
        <FormGroup label="Description">
          <input
            className="form-input"
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
            placeholder="e.g. Floral Print"
          />
        </FormGroup>
        <FormGroup label="Fabric">
          <select
            className="form-select"
            value={form.itemType}
            onChange={(e) => set('itemType', e.target.value)}
          >
            {itemTypeOptions.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
            <option value="__custom">+ New fabric...</option>
          </select>
          {form.itemType === '__custom' && (
            <input
              className="form-input"
              style={{ marginTop: 6 }}
              value={form.customFabric}
              onChange={(e) => set('customFabric', e.target.value)}
              placeholder="Enter new fabric"
            />
          )}
        </FormGroup>
        <FormGroup label="Colors (0–12)">
          <select
            className="form-select"
            value={form.colors}
            onChange={(e) => setColorsAndPieces(e.target.value)}
            disabled={!isNewLot && initial?.suitComponent === 'dupatta' && initial?.linkedLotId}
          >
            {COLOR_OPTIONS.map((n) => (
              <option key={n} value={n}>
                {n} color{n !== 1 ? 's' : ''}
              </option>
            ))}
          </select>
        </FormGroup>
        <FormGroup label="Pieces">
          <input
            className="form-input"
            type="number"
            min="0"
            value={form.pieces}
            onChange={(e) => set('pieces', e.target.value)}
            placeholder="0"
          />
        </FormGroup>
        <FormGroup label="Allot Date">
          <input
            className="form-input"
            type="date"
            value={form.allotDate}
            onChange={(e) => set('allotDate', e.target.value)}
            disabled={!isNewLot && initial?.suitComponent === 'dupatta' && initial?.linkedLotId}
          />
        </FormGroup>
        <FormGroup label="Party">
          <select
            className="form-select"
            value={form.partyId}
            onChange={(e) => {
              const selectedParty = parties.find((p) => p.id === e.target.value);
              set('partyId', e.target.value);
              set('partyName', selectedParty ? selectedParty.name : '');
              if (!e.target.value && isNewLot && lotCreationMode !== 'single') {
                set('status', 'pending');
              }
            }}
          >
            <option value="">— Select Party —</option>
            {recentParties.length > 0 && (
              <optgroup label="Recent">
                {recentParties.map((p) => (
                  <option key={`recent-${p.id}`} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label={recentParties.length > 0 ? 'All parties' : 'Parties'}>
              {(recentParties.length > 0 ? otherParties : parties).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          </select>
        </FormGroup>
        <FormGroup label="Status">
          <select
            className="form-select"
            disabled={isLockedInOwnerBill}
            title={isLockedInOwnerBill ? `Locked in ${ownerBillLockLabel}` : undefined}
            style={
              form.status === 'completed'
                ? { backgroundColor: 'var(--success-bg, #dcfce7)', color: 'var(--success, #166534)', borderColor: 'var(--success-bg, #bbf7d0)', fontWeight: '600' }
                : {}
            }
            value={form.status}
            onChange={(e) => set('status', e.target.value)}
          >
            {(isNewLot && lotCreationMode !== 'single' && !form.partyId
              ? ['pending']
              : STATUS_OPTIONS
            ).map((s) => (
              <option key={s} value={s}>
                {s
                  .split(' ')
                  .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                  .join(' ')}
              </option>
            ))}
          </select>
        </FormGroup>
        <FormGroup label="Bill Amount (Rs)">
          {checkIsCombinedDupatta(initial) ? (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <div style={{ flex: 1, padding: '8px 12px', background: 'var(--card-bg)', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text-muted)', fontSize: 13 }}>
                Combined with main lot
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={isLockedInOwnerBill || isLinkedMainLockedInBill}
                title={isLockedInOwnerBill || isLinkedMainLockedInBill ? 'Main or Dupatta is already finalized in an Owner Bill' : undefined}
                onClick={onSeparateBill}
              >
                Separate Bill
              </button>
            </div>
          ) : (
            <input
              className="form-input"
              type="number"
              min="0"
              disabled={isLockedInOwnerBill}
              title={isLockedInOwnerBill ? `Locked in ${ownerBillLockLabel}` : undefined}
              value={form.billAmount}
              onChange={(e) => set('billAmount', e.target.value)}
              placeholder="45000"
            />
          )}
        </FormGroup>
        {/* <FormGroup label="Notes">
          <input className="form-input" value={form.notes} onChange={e => set('notes', e.target.value)} placeholder="Optional notes" />
        </FormGroup> */}
        {(form.status === 'dispatched' ||
          form.status === 'received back' ||
          form.status === 'completed') && (
            <FormGroup label="Dispatch Date">
              <input
                className="form-input"
                type="date"
                value={form.dispatchDate}
                onChange={(e) => set('dispatchDate', e.target.value)}
              />
            </FormGroup>
          )}
        {(form.status === 'received back' || form.status === 'completed') && (
          <FormGroup label="Received Back Date">
            <input
              className="form-input"
              type="date"
              value={form.receivedBackDate}
              onChange={(e) => set('receivedBackDate', e.target.value)}
            />
          </FormGroup>
        )}
      </div>

      {/* Dupatta Details Section for 3-Piece */}
      {(!initial || initial.suitComponent !== 'dupatta') && (
        <div
          style={{
            display: 'grid',
            gridTemplateRows: form.suitType === '3-piece' ? '1fr' : '0fr',
            transition: 'grid-template-rows 0.4s cubic-bezier(0.4, 0, 0.2, 1), margin-top 0.4s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.4s cubic-bezier(0.4, 0, 0.2, 1)',
            marginTop: form.suitType === '3-piece' ? 24 : 0,
            opacity: form.suitType === '3-piece' ? 1 : 0,
            pointerEvents: form.suitType === '3-piece' ? 'auto' : 'none',
          }}
        >
          <div style={{ overflow: 'hidden' }}>
            <div
              style={{
                padding: 16,
                background: 'var(--dupatta-box-bg, rgba(168, 85, 247, 0.06))',
                borderRadius: 12,
                border: '1px solid var(--dupatta-box-border, rgba(168, 85, 247, 0.2))',
                boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.02)',
                transform: form.suitType === '3-piece' ? 'translateY(0)' : 'translateY(-10px)',
                transition: 'transform 0.4s cubic-bezier(0.4, 0, 0.2, 1)',
              }}
            >
              <h4 style={{ margin: '0 0 16px 0', color: 'var(--text-secondary, #334155)', fontSize: 15, fontWeight: 700 }}>Dupatta Details</h4>
              <div className="grid-2">
                <FormGroup label="Dupatta Party">
                  <select
                    className="form-select"
                    value={form.dupattaDetails.partyId}
                    onChange={(e) => {
                      const selectedParty = parties.find(p => p.id === e.target.value);
                      set('dupattaDetails', {
                        ...form.dupattaDetails,
                        partyId: e.target.value,
                        partyName: selectedParty ? selectedParty.name : ''
                      });
                    }}
                  >
                    <option value="">— Select Party —</option>
                    {recentParties.length > 0 && (
                      <optgroup label="Recent">
                        {recentParties.map((p) => (
                          <option key={`dupatta-recent-${p.id}`} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label={recentParties.length > 0 ? 'All parties' : 'Parties'}>
                      {(recentParties.length > 0 ? otherParties : parties).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </FormGroup>

                <FormGroup label="Fabric">
                  <select
                    className="form-select"
                    value={form.dupattaDetails.itemType || form.dupattaDetails.fabric || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      set('dupattaDetails', {
                        ...form.dupattaDetails,
                        itemType: val,
                        fabric: val === '__custom' ? form.dupattaDetails.customFabric : val,
                      });
                    }}
                  >
                    <option value="">— Select Fabric —</option>
                    {itemTypeOptions.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                    <option value="__custom">+ New fabric...</option>
                  </select>
                  {form.dupattaDetails.itemType === '__custom' && (
                    <input
                      className="form-input"
                      style={{ marginTop: 6 }}
                      value={form.dupattaDetails.customFabric}
                      onChange={(e) => set('dupattaDetails', { ...form.dupattaDetails, customFabric: e.target.value })}
                      placeholder="Enter new fabric"
                    />
                  )}
                </FormGroup>

                <FormGroup label="Quantity / Pieces">
                  <input
                    className="form-input"
                    type="number"
                    min="0"
                    value={form.dupattaDetails.quantity !== '' ? form.dupattaDetails.quantity : form.pieces}
                    onChange={(e) => set('dupattaDetails', { ...form.dupattaDetails, quantity: e.target.value })}
                    placeholder="0"
                  />
                </FormGroup>

                {form.ownerBillingChoice === 'separate' && (
                  <FormGroup label="Dupatta Owner Bill (Rs)">
                    <input
                      className="form-input"
                      type="number"
                      min="0"
                      disabled={isLinkedDupattaLockedInBill}
                      title={isLinkedDupattaLockedInBill ? `Locked in Owner Bill #${linkedDupattaBilledBillNo}` : undefined}
                      value={form.dupattaDetails.billAmount || ''}
                      onChange={(e) => set('dupattaDetails', { ...form.dupattaDetails, billAmount: e.target.value })}
                      placeholder="e.g. 5000"
                    />
                  </FormGroup>
                )}
              </div>

              <LotNoteSection
                noteState={dupattaNotes}
                label="Dupatta Description"
                pillLabel="Dupatta Voice"
                partyTitle="Dupatta Party Note"
                partyVoiceLabel="Dupatta Party Voice"
                placeholder="Optional dupatta description or voice note (dupatta party can read)..."
                lockedPlaceholder="Locked after dupatta approval — dupatta description & voice cannot be edited once approved"
                lotId={initialLinkedDupattaId}
                businessOwnerId={initial?.businessOwnerId || form.saveBusinessOwnerId || defaultNewLotOwnerId}
                locked={isDupattaAdminNoteLocked}
                containerStyle={{ marginTop: 12 }}
              />

              <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px dashed var(--border, #cbd5e1)' }}>
                <h5 style={{ margin: '0 0 10px 0', fontSize: 13, color: 'var(--text-secondary, #475569)' }}>Owner Billing Preference</h5>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  <button
                    type="button"
                    disabled={isLockedInOwnerBill || isLinkedDupattaLockedInBill}
                    onClick={() => {
                      if (mergedDupattaAmount > 0) {
                        setForm((f) => ({
                          ...f,
                          ownerBillingChoice: 'separate',
                          billAmount: Math.max(0, (Number(f.billAmount) || 0) - mergedDupattaAmount),
                          dupattaDetails: { ...f.dupattaDetails, billAmount: mergedDupattaAmount },
                        }));
                        setMergedDupattaAmount(0);
                      } else {
                        set('ownerBillingChoice', 'separate');
                      }
                    }}
                    style={{
                      flex: '1 1 135px',
                      padding: '8px',
                      borderRadius: '6px',
                      border: form.ownerBillingChoice === 'separate' ? '1px solid var(--success, #10b981)' : '1px solid var(--border, #e2e8f0)',
                      background: form.ownerBillingChoice === 'separate' ? 'var(--success-bg, #ecfdf5)' : 'var(--card-bg, #ffffff)',
                      color: form.ownerBillingChoice === 'separate' ? 'var(--success, #10b981)' : 'var(--text-muted, #64748b)',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: isLockedInOwnerBill || isLinkedDupattaLockedInBill ? 'not-allowed' : 'pointer',
                      opacity: isLockedInOwnerBill || isLinkedDupattaLockedInBill ? 0.6 : 1,
                      textAlign: 'left'
                    }}
                  >
                    <div style={{ marginBottom: 4 }}>Separate Bills</div>
                    <div style={{ fontSize: '10px', fontWeight: 400 }}>Main & Dupatta lots will each bill the owner their respective amounts.</div>
                  </button>
                  <button
                    type="button"
                    disabled={isLockedInOwnerBill || isLinkedDupattaLockedInBill}
                    onClick={async () => {
                      if (form.ownerBillingChoice === 'combined') return;
                      const dupattaBill = Number(form.dupattaDetails.billAmount) || 0;
                      if (dupattaBill > 0) {
                        const result = await Swal.fire({
                          title: 'Combine Bills?',
                          text: `Do you want to add the Dupatta bill (Rs ${dupattaBill}) to the Main lot bill? The Dupatta bill will be set to 0.`,
                          icon: 'question',
                          showCancelButton: true,
                          confirmButtonText: 'Yes, Combine',
                          cancelButtonText: 'Cancel'
                        });
                        if (result.isConfirmed) {
                          setMergedDupattaAmount(dupattaBill);
                          setForm(f => ({
                            ...f,
                            ownerBillingChoice: 'combined',
                            billAmount: (Number(f.billAmount) || 0) + dupattaBill,
                            dupattaDetails: { ...f.dupattaDetails, billAmount: 0 }
                          }));
                        }
                      } else {
                        setMergedDupattaAmount(0);
                        set('ownerBillingChoice', 'combined');
                      }
                    }}
                    style={{
                      flex: '1 1 135px',
                      padding: '8px',
                      borderRadius: '6px',
                      border: form.ownerBillingChoice === 'combined' ? '1px solid var(--warning, #f59e0b)' : '1px solid var(--border, #e2e8f0)',
                      background: form.ownerBillingChoice === 'combined' ? 'var(--warning-bg, #fffbeb)' : 'var(--card-bg, #ffffff)',
                      color: form.ownerBillingChoice === 'combined' ? 'var(--warning, #d97706)' : 'var(--text-muted, #64748b)',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: isLockedInOwnerBill || isLinkedDupattaLockedInBill ? 'not-allowed' : 'pointer',
                      opacity: isLockedInOwnerBill || isLinkedDupattaLockedInBill ? 0.6 : 1,
                      textAlign: 'left'
                    }}
                  >
                    <div style={{ marginBottom: 4 }}>Combined Bill</div>
                    <div style={{ fontSize: '10px', fontWeight: 400 }}>Main lot will combine both bills. Dupatta lot will show Rs 0 for owner.</div>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Admin Written & Voice Notes (inline composer; locked after approval) + Party Note Preview */}
      <LotNoteSection
        noteState={mainNotes}
        label="Admin Note"
        pillLabel="Admin Voice"
        partyTitle="Party Note"
        partyVoiceLabel="Party Voice"
        placeholder="Optional admin written or voice note (party user can read)..."
        lockedPlaceholder="Locked after lot approval — admin note cannot be edited once approved"
        lotId={initial?.id || initial?._id}
        businessOwnerId={initial?.businessOwnerId || form.saveBusinessOwnerId || defaultNewLotOwnerId}
        locked={isAdminNoteLocked}
        containerStyle={{ marginTop: 18, paddingTop: 14, borderTop: '1px dashed var(--border, #cbd5e1)' }}
      />

      <div
        className="modal-footer"
        style={{
          padding: '16px 0 0',
          borderTop: '1px solid var(--border)',
          marginTop: 24,
          background: 'transparent',
        }}
      >
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
          Cancel
        </button>
        <button
          type="submit"
          className="btn btn-primary"
          disabled={
            saving ||
            mainNotes.adminVoiceBusy ||
            (form.suitType === '3-piece' && (!initial || initial.suitComponent !== 'dupatta') && dupattaNotes.adminVoiceBusy)
          }
          style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}
        >
          {saving ? (
            <>
              <Loader /> Saving...
            </>
          ) : mainNotes.adminVoiceBusy ||
            (form.suitType === '3-piece' && (!initial || initial.suitComponent !== 'dupatta') && dupattaNotes.adminVoiceBusy) ? (
            'Finish voice note first…'
          ) : (
            saveButtonLabel
          )}
        </button>
      </div>
    </form>
  );
}

export default LotForm;

