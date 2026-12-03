/**
 * TraqHACCP Pâtisserie — Modales (point d'entrée).
 * Le code vit dans modals-*.js ; ce fichier conserve l'API historique (app.js, auth.js).
 */
export { closeModals } from './modals-core.js';
export { deleteLot, executeAutomatedScan, handleFileUpload, handleTraceFormSubmit, openAdjustStockModal, openLotEditModal, openNewEntryModal, openScanModal, processLabelImage, saveAdjustedStock, setCategoryFilter, toggleAlertsOnly } from './modals-lots.js';
export { addRecipeIngredientRow, autoFillIngName, deleteRecipe, handleRecipeFormSubmit, openNewRecipeModal, openRecipeEditModal, removeRecipeIngredientRow } from './modals-recipes.js';
export { adjustDestockMultiplier, confirmStockDepletion, handleSaleDeleteSubmit, handleSaleEditSubmit, openCustomSaleModal, openSaleDeleteModal, openSaleEditModal, renderDestockIngredientsList, startSaleWorkflow, toggleCustomerTypeInputs, toggleSaleEditAddress } from './modals-sales.js';
export { adjustSecondaryDelay, createSecondaryFromLot, deleteSecondaryDlc, deleteWitnessSample, handleSecondaryDlcSubmit, handleWitnessFormSubmit, openInspectionModal, openNewSecondaryDlcModal, openWitnessSampleModal } from './modals-dlc.js';
export { deleteTeamMember, handleAddUserSubmit, handleOperatorPinInput, handleSwitchOperator, openAddUserModal, openOperatorModal } from './modals-operators.js';
