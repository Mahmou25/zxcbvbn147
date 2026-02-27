
import React from 'react';
import SecurityLock from './SecurityLock';

const InventoryLock: React.FC<{ onUnlockSuccess: () => void }> = ({ onUnlockSuccess }) => {
    return (
        <SecurityLock 
            title="المخازن مقفلة" 
            storageKey="inventoryPassword" 
            onUnlockSuccess={onUnlockSuccess} 
        />
    );
};

export default InventoryLock;
