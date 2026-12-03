import { COLUMNS, DATE_COLS, CHECKBOX_COLS, FORM_FIELDS } from './config.js';
import { APP_VERSION, APP_NAME, APP_AUTHOR } from './version.js';
import { formatDate, parseDate, isValidDate, autoGrowTextarea, wrapSelection, shortcutKey, expandRelativeDate } from './utils.js';
import { getJobs, autoSave as doAutoSave, addJob as doAddJob, deleteJob as doDeleteJob, duplicateJob as doDuplicateJob, getColumnWidths, saveColumnWidths, loadFromFile as doLoadFromFile, saveCSV as doSaveCSV, pushUndo, undo, holdRow, getHeldRowId, releaseRow } from './data.js';
import { renderTableBody, updateStats, showStatus, filterTable, renderForm, renderTable, renderRowColorsMenuItem } from './ui.js';
import { t, setLanguage } from './i18n.js';
import { openDateCalendarDirect, closeCalendarPopup, positionCalendarPopup, selectDateCalendarDirect, setOnDateSelectedInEdit, setEditingCellState } from './calendar.js';
import { handleVimKeydown, isVimEnabled, setVimEnabled, isLeaveInsertChord, handleConfirmKey } from './vim.js';

let editingCell = null;
let tooltipEl = null;
let tooltipTimeout = null;
let activeDeleteKeydownHandler = null;
let modalReturnFocus = null;
let hoveredRowIndex = null;

function hideTooltip() {
    if (tooltipTimeout) {
        clearTimeout(tooltipTimeout);
        tooltipTimeout = null;
    }
    if (tooltipEl) tooltipEl.classList.remove('visible');
}

export function setEditingCell(cell) {
    editingCell = cell;
}

export function getEditingCell() {
    return editingCell;
}

setOnDateSelectedInEdit((textarea, dateStr) => {
    const cell = editingCell;
    if (!cell) return;
    
    pushUndo();
    const jobsArr = getJobs();
    jobsArr[cell.index][cell.col] = DATE_COLS.includes(cell.col) ? parseDate(dateStr) : dateStr;
    holdRow(cell.index);

    finishEditing();
    
    doAutoSave(jobsArr);
    renderTableBody();
    updateStats();
});

export function editCell(td, index, col) {
    if (document.getElementById('modal').classList.contains('active')) return;
    hideTooltip();

    if (editingCell) {
        const activeInput = document.querySelector('.floating-editor textarea');
        if (activeInput) {
            saveEdited(activeInput, editingCell.index, editingCell.col);
        } else {
            finishEditing();
        }
        const colEscaped = col.replace(/'/g, "\\'");
        td = document.querySelector(`#table-body tr[data-index="${index}"] td[data-col="${colEscaped}"]`);
        if (!td) return;
    }
    const job = getJobs()[index];
    const value = job[col] || '';
    const isDate = DATE_COLS.includes(col) || col === 'Tooriku saabumise kuupäev EE';
    const textToMeasure = isDate ? formatDate(value) : value;
    
    const rect = td.getBoundingClientRect();
    const maxPopupWidth = 400;
    
    const floatingEditor = document.createElement('div');
    floatingEditor.className = 'floating-editor' + (isDate ? ' date-editor' : '');
    floatingEditor.style.position = 'fixed';
    floatingEditor.style.top = rect.top + 'px';
    floatingEditor.style.left = rect.left + 'px';
    floatingEditor.style.width = 'auto';
    floatingEditor.style.zIndex = '1000';
    
    const input = document.createElement('textarea');
    input.rows = 1;
    floatingEditor.appendChild(input);

    document.body.appendChild(floatingEditor);
    
    input.value = textToMeasure;
    const listeners = new AbortController();
    let preferredWidth = rect.width;
    const positionEditor = () => {
        if (!floatingEditor.isConnected) return;
        const margin = 8;
        const anchor = td.getBoundingClientRect();
        floatingEditor.style.width = Math.min(preferredWidth, window.innerWidth - margin * 2) + 'px';
        input.style.maxWidth = '100%';
        input.style.minWidth = '0';
        input.style.maxHeight = Math.max(24, window.innerHeight - margin * 2 - 8) + 'px';
        autoGrowTextarea(input);
        input.style.overflowY = input.scrollHeight > input.clientHeight ? 'auto' : 'hidden';
        const size = floatingEditor.getBoundingClientRect();
        floatingEditor.style.left = Math.max(margin, Math.min(anchor.left, window.innerWidth - size.width - margin)) + 'px';
        floatingEditor.style.top = Math.max(margin, Math.min(anchor.top, window.innerHeight - size.height - margin)) + 'px';
        if (document.getElementById('calendar-popup')) {
            positionCalendarPopup(floatingEditor.querySelector('.calendar-edit-btn') || floatingEditor);
        }
    };
    const tableWrap = td.closest('.table-wrap');
    const handleScroll = () => {
        if (!floatingEditor.isConnected) return;
        const anchor = td.getBoundingClientRect();
        const visible = tableWrap.getBoundingClientRect();
        const headerBottom = tableWrap.querySelector('thead').getBoundingClientRect().bottom;
        if (anchor.bottom <= Math.max(visible.top, headerBottom) || anchor.top >= visible.bottom ||
            anchor.right <= visible.left || anchor.left >= visible.right) {
            saveEdited(input, index, col);
        } else positionEditor();
    };
    tableWrap.addEventListener('scroll', handleScroll, { signal: listeners.signal });
    window.addEventListener('resize', positionEditor, { signal: listeners.signal });
    
    requestAnimationFrame(() => {
        if (!floatingEditor.isConnected) return;
        const measureDiv = document.createElement('div');
        measureDiv.style.position = 'absolute';
        measureDiv.style.visibility = 'hidden';
        measureDiv.style.whiteSpace = 'nowrap';
        measureDiv.style.fontSize = getComputedStyle(document.documentElement).getPropertyValue('--font-row-size');
        measureDiv.style.fontFamily = window.getComputedStyle(td).fontFamily;
        measureDiv.textContent = textToMeasure;
        document.body.appendChild(measureDiv);
        
        let textWidth = measureDiv.scrollWidth;
        document.body.removeChild(measureDiv);
        
        let popupWidth;
        if (textWidth + 8 <= rect.width) {
            popupWidth = rect.width;
        } else {
            popupWidth = Math.min(textWidth + 8, maxPopupWidth);
        }
        if (isDate) {
            popupWidth = Math.max(popupWidth, Math.max(textWidth, 60) + 8 + 2 + 22 + 8);
        }
        preferredWidth = popupWidth;
        if (isDate) {
            input.style.width = (Math.max(textWidth, 60) + 8) + 'px';
        }
        if (isDate) {
            input.style.whiteSpace = 'nowrap';
            input.style.flex = 'none';
        } else {
            input.style.whiteSpace = 'pre-wrap';
        }
        positionEditor();
    });
    
    if (isDate) {
        const calBtn = document.createElement('button');
        calBtn.className = 'calendar-edit-btn';
        calBtn.type = 'button';
        calBtn.onmousedown = function(e) {
            e.preventDefault();
            e.stopPropagation();
            openDateCalendarDirect(td, index, col, input.value, calBtn);
        };
        floatingEditor.appendChild(calBtn);
    }
    
    input.addEventListener('blur', function() {
        setTimeout(() => {
            if (document.getElementById('calendar-popup')) return;
            saveEdited(input, index, col);
        }, 10);
    });
    
    input.addEventListener('keydown', function(e) {
        const key = shortcutKey(e);
        // Vim mode: "jk" leaves insert mode and keeps the text, like nvim.
        if (isLeaveInsertChord(e, input)) {
            e.preventDefault();
            saveEdited(input, index, col);
        } else if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            saveEdited(input, index, col);
        } else if (e.key === 'Escape') {
            e.preventDefault();
            finishEditing();
        } else if (e.ctrlKey && !e.shiftKey && key === 'b') {
            e.preventDefault();
            wrapSelection(input, '**');
            positionEditor();
        } else if (e.ctrlKey && !e.shiftKey && key === 'i') {
            e.preventDefault();
            wrapSelection(input, '!!');
            positionEditor();
        } else if (e.ctrlKey && e.shiftKey && key === 's') {
            e.preventDefault();
            wrapSelection(input, '~~');
            positionEditor();
        }
    });
    
    input.addEventListener('input', function() {
        positionEditor();
    });
    
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    editingCell = { td, index, col, isDate, listeners };
    const onCalendarClose = isDate
        ? () => saveEdited(input, index, col)
        : finishEditing;
    setEditingCellState(() => editingCell, onCalendarClose);
    td.style.visibility = 'hidden';
    td.classList.add('editing');
}

export function saveEdited(input, index, col) {
    if (!editingCell || editingCell.index !== index || editingCell.col !== col) return;
    pushUndo();
    let value = editingCell.isDate ? expandRelativeDate(input.value) : input.value;
    if (DATE_COLS.includes(col)) {
        value = storedDate(value);
        if (value === null) {
            showStatus(t('toast.invalidDateFormat'), 'error');
            finishEditing();
            return;
        }
    }
    const jobsArr = getJobs();
    jobsArr[index][col] = value;
    holdRow(index);

    finishEditing();
    doAutoSave(jobsArr);
    renderTableBody();
    updateStats();
}

// A typed date as stored in a date column: "dd.mm" gets this year, "t5" is
// relative to today. '' stays empty; null means it is not a valid date.
function storedDate(text) {
    let value = expandRelativeDate(text);
    if (!value) return '';
    if (/^\d{1,2}\.\d{1,2}$/.test(value)) {
        const [d, m] = value.split('.');
        value = d.padStart(2, '0') + '.' + m.padStart(2, '0') + '.' + new Date().getFullYear();
    }
    const parsed = parseDate(value);
    return isValidDate(parsed) ? parsed : null;
}

// ---- Cell copy / paste ------------------------------------------------------
// One register shared by Ctrl+C / Ctrl+V on the hovered cell and vim's y / p.
// Ctrl+C also puts the text on the system clipboard, and Ctrl+V takes text
// copied anywhere else (Excel, e-mail). A checkbox only takes a checkbox.

const CELL_SELECTOR = '#table-body td[data-col], #table-body td[data-checkbox]';
let cellRegister = null;
// Remembered by job id, so a re-render (poll, save) keeps it.
let hoveredCell = null;

function cellInfo(td) {
    const index = parseInt(td?.dataset.index, 10);
    const job = getJobs()[index];
    if (!job) return null;
    const checkbox = td.dataset.checkbox !== undefined;
    const col = (td.dataset.col ?? td.dataset.checkbox).replace(/\\'/g, "'");
    return { index, col, checkbox, job };
}

function findCell(jobId, col) {
    const index = getJobs().findIndex(job => job._id === jobId);
    if (index < 0) return null;
    return [...document.querySelectorAll(`#table-body tr[data-index="${index}"] td`)]
        .find(td => td.matches(CELL_SELECTOR) && cellInfo(td)?.col === col) || null;
}

export function getCellRegister() {
    return cellRegister;
}

export function copyCell(td) {
    const cell = cellInfo(td);
    if (!cell) return null;
    const raw = cell.job[cell.col];
    const value = cell.checkbox ? !!raw : String(raw ?? '');
    const isDate = DATE_COLS.includes(cell.col) || cell.col === 'Tooriku saabumise kuupäev EE';
    const text = cell.checkbox ? (value ? 'x' : '') : isDate ? formatDate(value) : value;
    cellRegister = { checkbox: cell.checkbox, value, text, at: Date.now() };
    showStatus(t('toast.cellCopied'), 'success');
    return cellRegister;
}

export function pasteCell(td, clip = cellRegister) {
    const cell = cellInfo(td);
    if (!cell) return false;
    if (!clip) {
        showStatus(t('toast.nothingCopied'), 'error');
        return false;
    }
    if (cell.checkbox !== clip.checkbox) {
        showStatus(t(cell.checkbox ? 'toast.pasteNeedsCheckbox' : 'toast.pasteCheckboxOnly'), 'error');
        return false;
    }
    if (cell.checkbox) {
        if (!!cell.job[cell.col] !== clip.value) toggleField(cell.index, cell.col, clip.value);
        showStatus(t('toast.cellPasted'), 'success');
        return true;
    }
    let value = clip.text;
    if (DATE_COLS.includes(cell.col)) {
        value = storedDate(value.trim());
        if (value === null) {
            showStatus(t('toast.invalidDateFormat'), 'error');
            return false;
        }
    }
    if ((cell.job[cell.col] ?? '') !== value) {
        pushUndo();
        cell.job[cell.col] = value;
        holdRow(cell.index);
        doAutoSave(getJobs());
        renderTableBody();
        updateStats();
    }
    showStatus(t('toast.cellPasted'), 'success');
    return true;
}

// Vim mode works on its cursor cell; otherwise the cell under the mouse,
// or a cell focused with the keyboard.
function clipboardCell() {
    const focused = document.activeElement?.closest?.(CELL_SELECTOR) || null;
    const hovered = hoveredCell ? findCell(hoveredCell.jobId, hoveredCell.col) : null;
    return isVimEnabled() ? focused || hovered : hovered || focused;
}

// Text fields, the editor and the add form keep their own copy and paste.
function cellClipboardAllowed() {
    if (editingCell || document.getElementById('modal').classList.contains('active')) return false;
    const active = document.activeElement;
    if (!active) return true;
    if (active.isContentEditable || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT') return false;
    return !(active.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'reset'].includes(active.type));
}

// Ctrl+C copies the cell itself (selected text is copied as usual) and puts
// the text on the system clipboard too. Ctrl+V lets the browser send its
// "paste" event, which carries text copied anywhere; when no event comes (no
// selection or text field to paste into), the cell copied here is pasted.
let pasteEventSeen = false;

function handleCellClipboardKey(e, key) {
    if (!e.ctrlKey || e.shiftKey || e.altKey || (key !== 'c' && key !== 'v')) return false;
    if (!cellClipboardAllowed()) return false;
    const td = clipboardCell();
    if (!td) return false;
    if (key === 'c') {
        if (window.getSelection()?.toString()) return false;
        e.preventDefault();
        const copied = copyCell(td);
        if (copied) navigator.clipboard?.writeText(copied.text).catch(() => {});
        return true;
    }
    pasteEventSeen = false;
    setTimeout(() => {
        if (!pasteEventSeen && td.isConnected) pasteCell(td);
    }, 0);
    return true;
}

// Chrome sends "paste" outside a text field only when "beforepaste" is
// cancelled; that does not cancel the paste itself.
function onBeforePaste(e) {
    if (cellClipboardAllowed() && clipboardCell()) e.preventDefault();
}

function onPaste(e) {
    pasteEventSeen = true;
    if (!cellClipboardAllowed()) return;
    const td = clipboardCell();
    if (!td) return;
    e.preventDefault();
    // A spreadsheet cell comes with a trailing line break.
    const text = (e.clipboardData?.getData('text/plain') ?? '').replace(/\r?\n$/, '');
    // Our own copy keeps its kind (a checkbox); other text pastes as text.
    if (cellRegister && cellRegister.text === text) pasteCell(td, cellRegister);
    else if (text) pasteCell(td, { checkbox: false, value: text, text });
    else showStatus(t('toast.nothingCopied'), 'error');
}

export function finishEditing() {
    if (!editingCell) return;
    editingCell.listeners?.abort();
    closeCalendarPopup();
    const floatingEditor = document.querySelector('.floating-editor');
    if (floatingEditor) floatingEditor.remove();
    const td = editingCell.td;
    if (td) {
        td.style.visibility = '';
        td.classList.remove('editing');
    }
    editingCell = null;
    setEditingCellState(null, null);
    // The editor or calendar may have been closed with the pointer already
    // outside the table; no mouseleave follows then.
    setTimeout(releaseRowIfLeft, 0);
    // Vim mode returns to the cell, unless focus already moved somewhere else.
    if (isVimEnabled() && td?.isConnected && document.activeElement === document.body) {
        td.focus({ preventScroll: true });
    }
}

export function deleteRow(index) {
    const jobToDelete = getJobs()[index];
    if (!jobToDelete) {
        showStatus(t('toast.jobNotFound'), 'error');
        return;
    }
    hideTooltip();

    const popup = document.getElementById('confirm-popup');
    const cancelBtn = document.getElementById('confirm-cancel');
    const okBtn = document.getElementById('confirm-ok');
    const returnFocus = document.activeElement;

    popup.style.display = 'flex';
    cancelBtn.focus();
    document.removeEventListener('keydown', handleKeydown);

    if (activeDeleteKeydownHandler) {
        document.removeEventListener('keydown', activeDeleteKeydownHandler, true);
    }

    function close() {
        popup.style.display = 'none';
        if (activeDeleteKeydownHandler) {
            document.removeEventListener('keydown', activeDeleteKeydownHandler, true);
            activeDeleteKeydownHandler = null;
        }
        document.addEventListener('keydown', handleKeydown);
        okBtn.onclick = null;
        cancelBtn.onclick = null;
        if (isVimEnabled() && returnFocus?.isConnected && returnFocus !== document.body) {
            returnFocus.focus({ preventScroll: true });
        }
    }

    function onKey(e) {
        if (handleConfirmKey(e, okBtn, cancelBtn)) return;
        if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            close();
            return;
        }
        if (e.key === 'Tab') {
            const focusables = [cancelBtn, okBtn];
            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            if (e.shiftKey) {
                if (document.activeElement === first || !popup.contains(document.activeElement)) {
                    e.preventDefault();
                    last.focus();
                }
            } else {
                if (document.activeElement === last || !popup.contains(document.activeElement)) {
                    e.preventDefault();
                    first.focus();
                }
            }
            e.stopPropagation();
            return;
        }
    }
    activeDeleteKeydownHandler = onKey;
    document.addEventListener('keydown', onKey, true);

    okBtn.onclick = function() {
        close();
        const currentJobs = getJobs();
        let targetIndex = index;
        if (currentJobs[index] !== jobToDelete) {
            targetIndex = currentJobs.indexOf(jobToDelete);
        }
        if (targetIndex !== -1) {
            doDeleteJob(targetIndex);
            renderTableBody();
            updateStats();
            showStatus(t('toast.jobDeleted'), 'success');
        } else {
            showStatus(t('toast.jobNotFound'), 'error');
        }
    };
    cancelBtn.onclick = close;
}

export function toggleField(index, col, value) {
    pushUndo();
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const jobsArr = getJobs();
    if (col === 'Valmis') jobsArr[index]['Valmis kpv'] = value ? today : '';
    if (col === 'Alustatud') jobsArr[index]['Alustamise kpv'] = value ? today : '';
    jobsArr[index][col] = value;
    holdRow(index);
    doAutoSave(jobsArr);
    renderTableBody();
    updateStats();
}

export function openModal() {
    if (editingCell) {
        const input = document.querySelector('.floating-editor textarea');
        if (input) saveEdited(input, editingCell.index, editingCell.col);
        else finishEditing();
    }
    modalReturnFocus = document.activeElement;
    const form = document.getElementById('add-form');
    form.querySelectorAll('input[type="text"]').forEach(i => i.value = '');
    
    document.querySelector('.app-container').inert = true;
    
    document.body.classList.add('modal-open');
    document.getElementById('modal').classList.add('active');
    form.elements['Töö Nr'].focus();
}

export function closeModal() {
    closeCalendarPopup();
    document.querySelector('.app-container').inert = false;
    
    document.body.classList.remove('modal-open');
    document.getElementById('modal').classList.remove('active');
    const returnFocus = modalReturnFocus?.isConnected ? modalReturnFocus : document.getElementById('btn-add-job');
    returnFocus?.focus();
    modalReturnFocus = null;
}

export function addJob(e) {
    e.preventDefault();
    const form = document.getElementById('add-form');
    const job = {};
    COLUMNS.forEach(col => job[col] = '');
    
    let hasError = false;
    FORM_FIELDS.forEach(f => {
        const col = f.col;
        const input = form.elements[col];
        if (input && input.value) {
            let val = f.isDate ? expandRelativeDate(input.value) : input.value;
            if (DATE_COLS.includes(col)) {
                if (/^\d{1,2}\.\d{1,2}$/.test(val)) {
                    const [d, m] = val.split('.');
                    val = d.padStart(2, '0') + '.' + m.padStart(2, '0') + '.' + new Date().getFullYear();
                }
                val = parseDate(val);
                if (val && !isValidDate(val)) {
                    showStatus(t('toast.invalidDate', { field: t(f.labelKey) }), 'error');
                    hasError = true;
                    return;
                }
            }
            job[col] = val;
        }
    });
    if (hasError) return;
    
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    job['Info sisestamise kuupäev'] = today;
    
    doAddJob(job);
    closeModal();
    renderTableBody();
    updateStats();
    showStatus(t('toast.jobAdded'), 'success');
}

export function handleKeydown(e) {
    const modal = document.getElementById('modal');
    if (modal.classList.contains('active') && e.key === 'Tab') {
        const focusable = [...modal.querySelectorAll('input, button, textarea, select, [tabindex]')]
            .filter(element => !element.disabled && element.tabIndex >= 0 && element.getClientRects().length);
        const first = focusable[0], last = focusable[focusable.length - 1];
        if (!modal.contains(document.activeElement) || (e.shiftKey && document.activeElement === first)) {
            e.preventDefault();
            (e.shiftKey ? last : first)?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first?.focus();
        }
        return;
    }
    if (handleVimKeydown(e)) return;
    const key = shortcutKey(e);
    const shortcutsPopup = document.getElementById('shortcuts-popup');
    const menuDropdown = document.getElementById('menu-dropdown');
    const fontPopup = document.getElementById('font-size-popup');
    const infoPopup = document.getElementById('info-popup');
    const syncPopup = document.getElementById('sync-popup');
    const conflictMergePopup = document.getElementById('conflict-merge-popup');
    if (e.key === 'Escape' && conflictMergePopup && conflictMergePopup.style.display !== 'none') {
        document.getElementById('conflict-merge-cancel')?.click();
        e.preventDefault();
        return;
    }
    if (e.key === 'Escape' && syncPopup && syncPopup.style.display !== 'none') {
        syncPopup.style.display = 'none';
        document.getElementById('sync-indicator')?.setAttribute('aria-expanded', 'false');
        e.preventDefault();
        return;
    }
    if (e.key === 'Escape' && fontPopup && fontPopup.style.display !== 'none') {
        fontPopup.style.display = 'none';
        e.preventDefault();
        return;
    }
    if (e.key === 'Escape' && shortcutsPopup && shortcutsPopup.style.display !== 'none') {
        shortcutsPopup.style.display = 'none';
        e.preventDefault();
        return;
    }
    if (e.key === 'Escape' && infoPopup && infoPopup.style.display !== 'none') {
        infoPopup.style.display = 'none';
        e.preventDefault();
        return;
    }
    if (e.key === 'Escape' && menuDropdown && menuDropdown.style.display !== 'none') {
        menuDropdown.style.display = 'none';
        e.preventDefault();
        return;
    }
    if (e.ctrlKey && key === 'z' && !document.getElementById('modal').classList.contains('active')) {
        const active = document.activeElement;
        if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
        e.preventDefault();
        if (undo()) {
            if (editingCell) finishEditing();
            renderTable();
            updateStats();
            showStatus(t('toast.undone'), 'success');
        }
        return;
    }
    if (handleCellClipboardKey(e, key)) return;
    if (e.ctrlKey && key === 'd') {
        if (document.getElementById('modal').classList.contains('active')) return;
        e.preventDefault();
        let index;
        if (editingCell) {
            index = editingCell.index;
            finishEditing();
        } else {
            const active = document.activeElement;
            const row = active && active.closest ? active.closest('tr[data-index]') : null;
            if (row) index = parseInt(row.getAttribute('data-index'), 10);
        }
        if (index == null && hoveredRowIndex != null) index = hoveredRowIndex;
        if (index == null || isNaN(index)) {
            showStatus(t('toast.selectRow'), 'error');
            return;
        }
        if (doDuplicateJob(index)) {
            renderTable();
            updateStats();
            showStatus(t('toast.rowCopied'), 'success');
        }
        return;
    }
    if (editingCell) {
        if (e.key === 'Escape') {
            closeCalendarPopup();
            finishEditing();
            e.preventDefault();
        }
    } else if (document.getElementById('modal').classList.contains('active')) {
        if (e.key === 'Escape') {
            if (document.getElementById('calendar-popup')) {
                closeCalendarPopup();
            } else {
                closeModal();
            }
            e.preventDefault();
        }
    } else {
        if (e.key === 'Escape') {
            closeCalendarPopup();
            e.preventDefault();
        } else if (e.key === 'Enter') {
            const active = document.activeElement;
            if (active && active.tagName === 'TD') {
                const colAttr = active.getAttribute('data-col');
                if (colAttr) {
                    const index = parseInt(active.getAttribute('data-index'));
                    editCell(active, index, colAttr.replace(/\\'/g, "'"));
                    e.preventDefault();
                }
            }
        } else if (e.key === ' ') {
            const active = document.activeElement;
            if (active && active.tagName === 'TD') {
                const checkbox = active.querySelector('input[type="checkbox"]');
                if (checkbox) {
                    checkbox.checked = !checkbox.checked;
                    checkbox.dispatchEvent(new Event('change'));
                    e.preventDefault();
                }
            }
        }
    }
}

// ---- Held row ----------------------------------------------------------------
// An edited row keeps its place (see holdRow in data.js) while the user works
// on it. With the mouse it is released once the pointer leaves the table, so
// rows never shift under the pointer; in vim mode once the cursor moves to
// another row.
let lastPointer = null;

function releaseHeldRow() {
    if (editingCell || !releaseRow()) return;
    renderTableBody();
    updateStats();
}

function releaseRowIfLeft() {
    if (!getHeldRowId() || editingCell || isVimEnabled() || !lastPointer) return;
    const under = document.elementFromPoint(lastPointer.x, lastPointer.y);
    if (!under?.closest('.table-wrap')) releaseHeldRow();
}

function attachHeldRowListeners(tbody) {
    const tableWrap = document.querySelector('.table-wrap');
    document.addEventListener('mousemove', e => { lastPointer = { x: e.clientX, y: e.clientY }; }, { passive: true });
    tableWrap?.addEventListener('mouseleave', e => {
        lastPointer = { x: e.clientX, y: e.clientY };
        if (!isVimEnabled()) releaseHeldRow();
    });
    tbody.addEventListener('focusin', e => {
        const heldId = getHeldRowId();
        if (!heldId || !isVimEnabled()) return;
        const row = e.target.closest('tr[data-index]');
        if (!row || getJobs()[parseInt(row.dataset.index, 10)]?._id === heldId) return;
        // After the vim cursor has recorded its new cell, which a re-render
        // inside this focus event would detach.
        setTimeout(releaseHeldRow, 0);
    });
}

export function attachEventListeners() {

    const tbody = document.getElementById('table-body');
    const addForm = document.getElementById('add-form');
    attachHeldRowListeners(tbody);
    tbody.addEventListener('click', function(e) {
        const btn = e.target.closest('.btn-delete');
        if (btn) {
            if (document.body.classList.contains('modal-open')) return;
            const index = parseInt(btn.getAttribute('data-index'), 10);
            deleteRow(index);
            return;
        }
        const td = e.target.closest('td');
        if (!td) return;
        if (td.querySelector('input')) return;
        const colAttr = td.getAttribute('data-col');
        if (!colAttr) return;
        const index = parseInt(td.getAttribute('data-index'));
        const col = colAttr.replace(/\\'/g, "'");
        editCell(td, index, col);
    });
    
    document.addEventListener('keydown', handleKeydown);
    document.addEventListener('beforepaste', onBeforePaste);
    document.addEventListener('paste', onPaste);

    addForm.addEventListener('submit', addJob);
    addForm.addEventListener('keydown', function(e) {
        if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
            const input = e.target;
            const col = input.getAttribute('name');
            // "t", "t5", "t-5" become the date first, so it can be checked before saving.
            const expanded = input.classList.contains('date-input') ? expandRelativeDate(input.value) : input.value;
            if (expanded !== input.value) {
                e.preventDefault();
                input.value = expanded;
            } else if (DATE_COLS.includes(col) && /^\d{1,2}\.\d{1,2}$/.test(input.value)) {
                e.preventDefault();
                const [d, m] = input.value.split('.');
                input.value = d.padStart(2, '0') + '.' + m.padStart(2, '0') + '.' + new Date().getFullYear();
            }
        }
    });
    
    const menuBtn = document.getElementById('btn-menu');
    const menuDropdown = document.getElementById('menu-dropdown');
    const shortcutsPopup = document.getElementById('shortcuts-popup');
    const infoPopup = document.getElementById('info-popup');
    
    function closeMenu() {
        menuDropdown.style.display = 'none';
    }
    
    menuBtn.addEventListener('click', function(e) {
        e.stopPropagation();
        menuDropdown.style.display = menuDropdown.style.display === 'none' ? 'flex' : 'none';
    });
    
    menuDropdown.addEventListener('click', function(e) {
        e.stopPropagation();
        // Language buttons keep the menu open so the switch is visible at once.
        const languageButton = e.target.closest('[data-language]');
        if (languageButton) {
            setLanguage(languageButton.dataset.language);
            return;
        }
        const item = e.target.closest('.menu-item');
        if (!item) return;
        const action = item.getAttribute('data-action');
        closeMenu();
        
        if (action === 'save-csv') {
            doSaveCSV();
        } else if (action === 'load-csv') {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = '.csv,.txt';
            input.addEventListener('change', function(e) {
                const file = e.target.files[0];
                if (!file) return;
                showStatus(t('toast.csvLoading'), 'success');
                doLoadFromFile(file).then(result => {
                    renderTable();
                    renderForm();
                    updateStats();
                    const skipped = result.count - result.added;
                    let msg = t('toast.csvLoaded');
                    if (result.added > 0) {
                        msg += t(result.added === 1 ? 'toast.csvAddedOne' : 'toast.csvAddedMany', { count: result.added });
                        if (skipped > 0) msg += t('toast.csvDuplicates', { count: skipped });
                    } else {
                        msg += t('toast.csvNone', { count: skipped });
                    }
                    showStatus(msg, 'success');
                }).catch(err => {
                    showStatus(t('toast.error', { message: err.message }), 'error');
                });
            });
            input.click();
        } else if (action === 'shortcuts') {
            shortcutsPopup.dataset.view = 'default';
            shortcutsPopup.style.display = shortcutsPopup.style.display === 'none' ? 'block' : 'none';
        } else if (action === 'info') {
            const grid = document.getElementById('info-grid');
            if (grid && infoPopup) {
                grid.innerHTML = '<div class="info-label">' + t('info.application') + '</div><div class="info-value">' + APP_NAME + '</div>'
                    + '<div class="info-label">' + t('info.version') + '</div><div class="info-value">' + APP_VERSION + '</div>'
                    + '<div class="info-label">' + t('info.author') + '</div><div class="info-value">' + APP_AUTHOR + '</div>';
                infoPopup.style.display = infoPopup.style.display === 'none' ? 'block' : 'none';
            }
        } else if (action === 'font-size') {
            const popup = document.getElementById('font-size-popup');
            const currentSize = parseInt(localStorage.getItem('fontSize') || '12');
            document.getElementById('font-size-slider').value = currentSize;
            document.getElementById('font-size-display').textContent = currentSize + ' px';
            popup.style.display = popup.style.display === 'none' ? 'block' : 'none';
        } else if (action === 'vim-mode') {
            setVimEnabled(!isVimEnabled());
            showStatus(t(isVimEnabled() ? 'vim.toastOn' : 'vim.toastOff'), 'success');
        } else if (action === 'row-colors') {
            const showRowColors = localStorage.getItem('showRowColors') !== 'false';
            localStorage.setItem('showRowColors', showRowColors ? 'false' : 'true');
            renderRowColorsMenuItem();
            renderTableBody();
        }
    });

    document.getElementById('font-size-slider').addEventListener('input', function() {
        const size = this.value;
        document.getElementById('font-size-display').textContent = size + ' px';
        setRowFontSize(size);
    });

    document.addEventListener('click', function(e) {
        if (menuDropdown.style.display !== 'none' && !menuDropdown.contains(e.target) && e.target !== menuBtn) {
            closeMenu();
        }
        if (shortcutsPopup.style.display !== 'none' && !shortcutsPopup.contains(e.target) && e.target !== menuBtn) {
            shortcutsPopup.style.display = 'none';
        }
        if (infoPopup && infoPopup.style.display !== 'none' && !infoPopup.contains(e.target) && e.target !== menuBtn) {
            infoPopup.style.display = 'none';
        }
        const fontPopup = document.getElementById('font-size-popup');
        if (fontPopup.style.display !== 'none' && !fontPopup.contains(e.target) && e.target !== menuBtn && e.target.getAttribute?.('data-action') !== 'font-size') {
            fontPopup.style.display = 'none';
        }
    });

    function showTooltip(target) {
        const text = target.getAttribute('data-tooltip');
        if (!text) return;

        if (!tooltipEl) {
            tooltipEl = document.createElement('div');
            tooltipEl.className = 'tooltip-popup';
            document.body.appendChild(tooltipEl);
        }
        tooltipEl.textContent = text;

        const rect = target.getBoundingClientRect();
        tooltipEl.classList.add('visible');
        const tooltipRect = tooltipEl.getBoundingClientRect();
        let left = rect.left + (rect.width - tooltipRect.width) / 2;
        let top = rect.bottom + 6;

        if (left < 4) left = 4;
        if (left + tooltipRect.width > window.innerWidth - 4) {
            left = window.innerWidth - tooltipRect.width - 4;
        }
        if (top + tooltipRect.height > window.innerHeight - 4) {
            top = rect.top - tooltipRect.height - 6;
        }

        tooltipEl.style.left = left + 'px';
        tooltipEl.style.top = top + 'px';
    }

    document.addEventListener('mouseover', function(e) {
        const hoveredRow = e.target && e.target.closest ? e.target.closest('tr[data-index]') : null;
        hoveredRowIndex = hoveredRow ? parseInt(hoveredRow.getAttribute('data-index'), 10) : null;
        const cell = cellInfo(e.target.closest?.(CELL_SELECTOR));
        hoveredCell = cell ? { jobId: cell.job._id, col: cell.col } : null;
        const target = e.target.closest('[data-tooltip]');
        if (!target) {
            if (tooltipTimeout) {
                clearTimeout(tooltipTimeout);
                tooltipTimeout = null;
            }
            return;
        }
        const text = target.getAttribute('data-tooltip');
        if (!text) {
            hideTooltip();
            return;
        }

        if (target.tagName === 'TD' && target.scrollWidth <= target.clientWidth) {
            if (tooltipTimeout) {
                clearTimeout(tooltipTimeout);
                tooltipTimeout = null;
            }
            hideTooltip();
            return;
        }

        if (tooltipTimeout) clearTimeout(tooltipTimeout);
        tooltipEl?.classList.remove('visible');
        tooltipTimeout = setTimeout(() => showTooltip(target), 500);
    });

    document.addEventListener('mouseout', function(e) {
        // The mouse left the window.
        if (!e.relatedTarget) hoveredCell = null;
        const target = e.target.closest('[data-tooltip]');
        if (!target || !e.relatedTarget || !target.contains(e.relatedTarget)) {
            hideTooltip();
        }
    });
}
