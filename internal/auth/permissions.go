package auth

// Permission constants used throughout the API.
const (
	PermInventoryRead  = "inventory.read"
	PermInventoryWrite = "inventory.write"
	PermUserRead       = "user.read"
	PermUserManage     = "user.manage"
	PermInstanceWrite  = "instance.write"
	PermCodesWrite     = "codes.write"
	PermRecoveryCodes  = "recovery.read"
)

// Roles known to the application.
const (
	RoleAdmin  = "admin"
	RoleMember = "member"
)

var rolePermissions = map[string]map[string]bool{
	RoleMember: {
		PermInventoryRead:  true,
		PermInventoryWrite: true,
		PermCodesWrite:     true,
	},
	RoleAdmin: {
		PermInventoryRead:  true,
		PermInventoryWrite: true,
		PermCodesWrite:     true,
		PermUserRead:       true,
		PermUserManage:     true,
		PermInstanceWrite:  true,
		PermRecoveryCodes:  true,
	},
}

// KnownRoles returns the list of valid roles.
func KnownRoles() []string { return []string{RoleAdmin, RoleMember} }

// IsValidRole reports whether role is a known role.
func IsValidRole(role string) bool {
	_, ok := rolePermissions[role]
	return ok
}

// RoleHasPermission reports whether the role grants the given permission.
func RoleHasPermission(role, permission string) bool {
	return rolePermissions[role][permission]
}

// PermissionsForRole returns the permissions granted to a role, sorted.
func PermissionsForRole(role string) []string {
	result := make([]string, 0, len(rolePermissions[role]))
	for permission, granted := range rolePermissions[role] {
		if granted {
			result = append(result, permission)
		}
	}
	return result
}
