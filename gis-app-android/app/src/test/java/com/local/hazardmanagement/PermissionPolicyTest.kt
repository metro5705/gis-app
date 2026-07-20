package com.local.hazardmanagement

import com.local.hazardmanagement.model.UserDTO
import com.local.hazardmanagement.model.UserRole
import com.local.hazardmanagement.model.ViewMode
import com.local.hazardmanagement.session.PermissionPolicy
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PermissionPolicyTest {
    private fun user(role: UserRole) = UserDTO("1", role.name.lowercase(), role, emptyList(), "", false, null)

    @Test fun normalUserCanCreateOnlyConstructionPoints() {
        assertTrue(PermissionPolicy.canCreate(user(UserRole.Normal), ViewMode.Construction))
        assertFalse(PermissionPolicy.canCreate(user(UserRole.Normal), ViewMode.Acceptance))
    }

    @Test fun advancedCanUseAcceptanceButOnlyAdminEditsAcceptance() {
        assertTrue(PermissionPolicy.canUseAcceptanceMode(user(UserRole.Advanced)))
        assertFalse(PermissionPolicy.canEditOrDelete(user(UserRole.Advanced), ViewMode.Acceptance))
        assertTrue(PermissionPolicy.canEditOrDelete(user(UserRole.Admin), ViewMode.Acceptance))
    }
}
