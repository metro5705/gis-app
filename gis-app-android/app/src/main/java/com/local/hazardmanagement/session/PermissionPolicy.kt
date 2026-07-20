package com.local.hazardmanagement.session

import com.local.hazardmanagement.model.UserDTO
import com.local.hazardmanagement.model.UserRole
import com.local.hazardmanagement.model.ViewMode

object PermissionPolicy {
    fun canCreate(user: UserDTO?, mode: ViewMode): Boolean {
        val role = user?.role ?: return false
        return if (mode == ViewMode.Acceptance) role == UserRole.Admin else true
    }

    fun canEditOrDelete(user: UserDTO?, mode: ViewMode): Boolean {
        val role = user?.role ?: return false
        if (role != UserRole.Advanced && role != UserRole.Admin) return false
        return if (mode == ViewMode.Acceptance) role == UserRole.Admin else true
    }

    fun canUseAcceptanceMode(user: UserDTO?): Boolean = user?.role == UserRole.Admin || user?.role == UserRole.Advanced
}
