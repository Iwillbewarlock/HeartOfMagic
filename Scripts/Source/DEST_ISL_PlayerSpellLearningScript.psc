Scriptname DEST_ISL_PlayerSpellLearningScript extends ReferenceAlias
; =============================================================================
; MERGED COMPATIBILITY PATCH — Heart of Magic + Sit Down and Read + GTS CE Bookworm trait support
; Base: "Immersive Spell Learning - DESTified" v1.4.5 by Hackfield
;   (nexusmods.com/skyrimspecialedition/mods/45514), which credits Ameisenfutter
;   (the original Immersive Spell Learning) and Parapets (Don't Eat Spell Tomes).
; Sit Down and Read part: "I Just Want to Sit Down and Read" by GiraPomba
;   (nexusmods.com/skyrimspecialedition/mods/121282).
; Not under Heart of Magic's MIT license; belongs to its original authors.
;
; Merged features:
;   [HoM]   SpellLearning_ISL study progress + completion callbacks
;   [SDR]   GPMA/OAR animation system, ImprovedCameraSE + TDM compat
;   [GTS]   Gate to Sovngarde CE Bookworm trait support: compatibility code only,
;           checks for the trait's effect and shortens study time (no GTS CE files included)
;   [FIX]   OnPlayerLoadGame save-load re-registration
;
; All features degrade gracefully if the respective mod is not installed.
; =============================================================================

import DEST_AliasExt
import DEST_UIExt

GlobalVariable Property GameHour auto

Formlist Property LastSpellTome Auto
Formlist Property SpellTome_Whitelist Auto

GlobalVariable Property hoursToMaster Auto
GlobalVariable Property hoursStudiedTotal Auto
GlobalVariable Property exhaustionPerHour Auto
GlobalVariable Property hoursLeft Auto

Message property StudyDaysMessage Auto
Message property StudyMonthsMessage Auto
Message property StudyContinueMessage Auto
Message property StudyStartMessage Auto
Message property StudyForgetMessage Auto
Message property ForgetSpellMessage Auto
Message property MagReqMessage Auto
Message property SchoolReqMessage Auto
Message property FPStudyDaysMessage Auto
Message property FPStudyMonthsMessage Auto
Message property FPStudyContinueMessage Auto
Message property FPStudyStartMessage Auto
Message property FPStudyForgetMessage Auto
Message property FPForgetSpellMessage Auto
Message property FPMagReqMessage Auto
Message property FPSchoolReqMessage Auto

Location Property WinterholdCollegeLocation auto
Location Property WinterholdCollegeArcanaeumLocation auto

MagicEffect Property RestedSkillEffect auto
MagicEffect Property RestedWellSkillEffect auto
MagicEffect Property BookwormTraitEffect auto		; [GTS] None if GTS CE not installed

Keyword Property LocTypeInn auto
Keyword Property LocTypePlayerHouse auto

Idle Property IdleBook_Reading auto
Idle Property IdleBookSitting_Reading auto
Idle Property IdleBook_TurnManyPages auto
Idle Property IdleBookSitting_TurnManyPages auto
Idle Property IdleStop_Loose Auto

ImageSpaceModifier Property FadeToBlackBackImod auto
ImageSpaceModifier Property FadeToBlackImod auto
ImageSpaceModifier Property FadeToBlackHoldImod auto

GlobalVariable Property playAnim auto
GlobalVariable Property FPerson auto
GlobalVariable Property fadeToBlack auto
GlobalVariable Property extraBonuses auto
GlobalVariable Property MagSkillReq auto
GlobalVariable Property timeMod auto
GlobalVariable Property forgetSpell auto
GlobalVariable Property BookwormTraitStudyBoost auto	; [GTS] None if GTS CE not installed

GlobalVariable Property baseMagReq auto
GlobalVariable Property baseSchoolReq auto
GlobalVariable Property SkillExp auto

Actor PlayerRef
MagicEffect SpellMagEffect
string person = "You"

Event OnInit()
	PlayerRef = Game.GetPlayer()
	RegisterForSpellTomeReadEvent(self)
EndEvent

; [FIX] Re-register spell tome event on save load (prevents silent breakage)
Event OnPlayerLoadGame()
	PlayerRef = Game.GetPlayer()
	UnregisterForSpellTomeReadEvent(self)
	Utility.Wait(0.3)
	RegisterForSpellTomeReadEvent(self)
EndEvent

Event OnSpellTomeRead(Book akBook, Spell akSpell, ObjectReference akContainer)

	SpellMagEffect = akSpell.GetNthEffectMagicEffect(0)

	if MagSkillReq.GetValue()
		if PlayerRef.GetBaseActorValue("Magicka") < baseMagReq.getValue()
			if FPerson.GetValue()
				FPMagReqMessage.show()
			else
				MagReqMessage.show()
			endif
			return
		elseif SpellMagEffect != None
			if PlayerRef.getAV(SpellMagEffect.GetAssociatedSkill()) < baseSchoolReq.getValue()
				if FPerson.GetValue()
					FPSchoolReqMessage.show()
				else
					SchoolReqMessage.show()
				endif
				return
			endif
		endif
	endif

	if FPerson.GetValue()
		person = "I"
	else
		person = "You"
	endif

	int buttonPressed = -1

	if !PlayerRef.HasSpell(akSpell)

		if SpellTome_Whitelist.HasForm(akBook)
			PlayerRef.AddSpell(akSpell)
			return
		endif

		int forget = 0

		if !LastSpellTome.HasForm(akBook) && (LastSpellTome.GetSize() > 0 )
			if FPerson.GetValue()
				forget = FPStudyForgetMessage.Show()
			else
				forget = StudyForgetMessage.Show()
			endif
			if forget == 0
				return
			endif
		endif

		self.CalculatehoursToMaster(akSpell)

		hoursLeft.setValue(hoursToMaster.getValue() - hoursStudiedTotal.getValue())

		if hoursLeft.getValue() < 1
			hoursLeft.setValue(1)
		endif

		if  forget == 1 || hoursStudiedTotal.getValue() == 0
			buttonPressed = getHoursToStudy(hoursToMaster)
		else
			buttonPressed = getHoursToStudy(hoursLeft,false)
		endif

		if buttonPressed < 1
			return
		elseif forget == 1 || hoursStudiedTotal.getValue() == 0
			hoursStudiedTotal.setValue(0)
			LastSpellTome.Revert()
			LastSpellTome.AddForm(akBook)
		endif

		self.Study(buttonPressed, akSpell)
	else
		if forgetSpell.GetValue()
			if FPerson.GetValue()
				buttonPressed = FPForgetSpellMessage.Show()
			else
				buttonPressed = ForgetSpellMessage.Show()
			endif
			if buttonPressed < 1
				return
			else
				PlayerRef.RemoveSpell(akSpell)
				HoMNotify(SpellLearning.NotificationText("hud.studyForgotten", "{{who}} have forgotten {{spell}}.", "who", person, "spell", akSpell.GetName()), person + " have forgotten " + akSpell.GetName() + ".")
			endif
		else
			string sAlreadyKnown = Game.GetGameSettingString("sAlreadyKnown")
			string sText = sAlreadyKnown + " " + akSpell.GetName() + "."
			; [HoM] the game's own text, already in the game's language: no key, so it always shows (not an XP alert)
			HoMNotify(SpellLearning.NotificationText("", sText), sText)
		endif
	endif

EndEvent

function CalculatehoursToMaster(Spell akSpell) ;D&D = 2 hours per level, check 10 + spell level
	Float SpellLevel = 5
	Float playerSchoolLevel = 2
	if SpellMagEffect != None
		SpellLevel = SpellMagEffect.GetSkillLevel()
		playerSchoolLevel = PlayerRef.getAV(SpellMagEffect.GetAssociatedSkill())
	endif
	Float mult = 1
	if extraBonuses.GetValue()
		mult = self.GetMultiplier()
	endif
	if SpellLevel < 5
		SpellLevel = 5
	endif
	if playerSchoolLevel < 2
		playerSchoolLevel = 2
	endif
;	float exp = SpellLevel / (math.pow(playerSchoolLevel, 1.3))
	float exp = math.sqrt(SpellLevel / playerSchoolLevel)
;	Int baseHours = Round(math.pow(SpellLevel, exp) * math.sqrt(SpellLevel))
	float baseHours = math.sqrt(math.pow(SpellLevel, exp)) * 2
	hoursToMaster.setValue(Round(baseHours / mult * timeMod.GetValue()) as int)
;	[GTS] Bookworm Trait — reduces study time. Property is None if GTS CE not installed.
	if BookwormTraitEffect && PlayerRef.hasMagicEffect(BookwormTraitEffect)
		if BookwormTraitStudyBoost && BookwormTraitStudyBoost.GetValue() > 0
			hoursToMaster.setValue(Round(baseHours / mult * timeMod.GetValue() / BookwormTraitStudyBoost.GetValue()) as int)
		endif
	endif
	if hoursToMaster.getValue() < 1
		hoursToMaster.setValue(1)
	endif
endfunction

function Study(int hoursStudied, Spell akSpell)
	; Do all checks
	if (PlayerRef.IsInCombat())		;Check if player is in combat
		HoMNotify(SpellLearning.NotificationText("hud.studyInCombat", "{{who}} cannot study while in combat.", "who", person), person + " cannot study while in combat.")
		return
	elseif (PlayerRef.IsTrespassing())		;Check if player is trespassing
		HoMNotify(SpellLearning.NotificationText("hud.studyTrespassing", "{{who}} cannot study whilst trespassing.", "who", person), person + " cannot study whilst trespassing.")
		return
	endif

	Game.DisablePlayerControls() ; take away control from player and sheath weapons if needed

	if (PlayerRef.IsWeaponDrawn())
		PlayerRef.SheatheWeapon()
		Utility.Wait(1.5)
	endif

	; [SDR] Camera state tracking — only force back to 1st person if WE forced 3rd
	int iCameraState
	int iCameraPluginVersion = SKSE.GetPluginVersion("ImprovedCameraSE")
	; [SDR] TDM detection for head-tracking disable
	int iTDMVersion = SKSE.GetPluginVersion("TrueDirectionalMovement")

	if playAnim.GetValue()
		; [SDR] Disable TDM head-tracking during study (safe no-op if TDM not installed)
		if iTDMVersion >= 0
			TrueDirectionalMovement.ToggleDisableHeadtracking("DEST_ISL.esp", True)
		endif

		if (PlayerRef.GetSitState() >= 3)		; choose and begin animation
			; [SDR] Only force 3rd person if in 1st person AND ImprovedCameraSE not present
			If PlayerRef.GetAnimationVariableInt("i1stPerson") == 1 && iCameraPluginVersion < 0
				iCameraState = 1
				Game.ForceThirdPerson()
			EndIf

			; [SDR] GPMA animation system (works with OAR if installed, vanilla idle fallback otherwise)
			PlayerRef.SetAnimationVariableInt("iGPMAOffsetType", 10)
			Debug.SendAnimationEvent(PlayerRef, "OffsetGPMA")
			Utility.Wait(3)
			PlayerRef.SetAnimationVariableInt("iGPMAOffsetType", 11)
		else
			; [SDR] Standing: use GPMA in 1st person, classic idle in 3rd person
			If PlayerRef.GetAnimationVariableInt("i1stPerson") == 1
				PlayerRef.SetAnimationVariableInt("iGPMAOffsetType", 10)
				Debug.SendAnimationEvent(PlayerRef, "OffsetGPMA")
				Utility.Wait(3)
			else
				PlayerRef.PlayIdle(IdleBook_Reading)
				Utility.Wait(3)
				PlayerRef.PlayIdle(IdleBook_TurnManyPages)
			EndIf
		endif

		; [SDR] Re-enable TDM head-tracking
		if iTDMVersion >= 0
			TrueDirectionalMovement.ToggleDisableHeadtracking("DEST_ISL.esp", False)
		endif
	endif

	Utility.Wait(1)		; fade out and wait game time

	if fadeToBlack.GetValue()

		FadeToBlackImod.Apply()

		Utility.Wait(2.5)

		FadeToBlackHoldImod.Apply()

		GameHour.Mod(hoursStudied)
		Utility.Wait(1)

		FadeToBlackBackImod.Apply()		; fade back in and wait for the animation to finish
		FadeToBlackHoldImod.Remove()
	else
		float i = 0
		while i < hoursStudied
			GameHour.Mod(1)
			i += 1
			Utility.Wait(1)
		endwhile
	endif

	; [SDR] Reset GPMA animation state after fade
	PlayerRef.SetAnimationVariableInt("iGPMAOffsetType", 10)

	Utility.Wait(2)

	hoursStudiedTotal.Mod(hoursStudied)		; update progress and notify the player

	; [HoM] Report study progress for XP gain
	SpellLearning_ISL.OnStudyProgress(akSpell, hoursStudied, hoursStudiedTotal.getValue(), hoursToMaster.getValue())

	globalvariable Survival_ModeEnabled = Game.GetFormFromFile(0x00000826, "ccqdrsse001-survivalmode.esl") as globalvariable
	if Survival_ModeEnabled && Survival_ModeEnabled.GetValue()
		survival_needexhaustion survivalQuest = Quest.GetQuest("Survival_NeedExhaustionQuest") as survival_needexhaustion
		if survivalQuest
			survivalQuest.IncreaseExhaustion(hoursStudied * exhaustionPerHour.getValue())
		endif
	endif

	globalvariable SH_SurvivalEnabled = Game.GetFormFromFile(0x2EB63, "SunHelmSurvival.esp") as globalvariable
	if SH_SurvivalEnabled
		globalvariable _SHFatigueShouldBeDisabled = Game.GetFormFromFile(0x752709, "SunHelmSurvival.esp") as globalvariable
		if SH_SurvivalEnabled.GetValue() && (!_SHFatigueShouldBeDisabled || !(_SHFatigueShouldBeDisabled.GetValue()))
			_SHFatigueSystem shQuest = Quest.GetQuest("_SHFatigueQuest") as _SHFatigueSystem
			if shQuest
				shQuest.IncreaseFatigueLevel(hoursStudied * exhaustionPerHour.getValue())
			endif
		endif
	endif

	; [HoM] Settings > Spell Tomes > Skill XP from Studying: off leaves skills to a skill mod.
	; Asked as "skip?" so that a missing native (an older SpellLearning_ISL.pex: None = false) raises the skill as ISL does
	if SkillExp.getValue() > 0 && SpellMagEffect != None && !SpellLearning_ISL.SkipStudySkillXP()
		Game.AdvanceSkill(SpellMagEffect.GetAssociatedSkill(), SkillExp.getValue() * hoursStudied)
	endif

	if hoursStudied == 1
		HoMNotify(SpellLearning.NotificationText("hud.studiedHour", "{{who}} studied {{spell}} for {{hours}} hour.", "who", person, "spell", akSpell.GetName(), "hours", hoursStudied as String), person + " studied " + akSpell.GetName() + " for " + hoursStudied as String + " hour.")
	else
		HoMNotify(SpellLearning.NotificationText("hud.studiedHours", "{{who}} studied {{spell}} for {{hours}} hours.", "who", person, "spell", akSpell.GetName(), "hours", hoursStudied as String), person + " studied " + akSpell.GetName() + " for " + hoursStudied as String + " hours.")
	endif

	if hoursStudiedTotal.getValue() >= hoursToMaster.getValue() as int
		; [HoM] Modify spell name BEFORE AddSpell so notification shows "(Learning - X%)"
		SpellLearning_ISL.OnStudyComplete(akSpell)
		PlayerRef.AddSpell(akSpell, false)
		HoMNotify(SpellLearning.NotificationText("hud.studyLearned", "{{who}} have learned {{spell}}.", "who", person, "spell", akSpell.GetName()), person + " have learned " + akSpell.GetName() + ".")
		LastSpellTome.Revert()
		hoursStudiedTotal.setValue(0)
	endif

	; [SDR] Stop GPMA animation and reset
	PlayerRef.playIdle(IdleStop_Loose)
	Debug.SendAnimationEvent(PlayerRef, "OffsetGPMAStop")
	PlayerRef.SetAnimationVariableInt("iGPMAOffsetType", 0)

	Utility.Wait(1)

	; [SDR] Only restore 1st person if we were the ones that forced 3rd
	if playAnim.GetValue() && iCameraState == 1
		Game.ForceFirstPerson()
	endif

	Game.EnablePlayerControls()		; and return control to player

endfunction

int function Round(float f)
	Int resultFloor = math.floor(f)
	float diffFloor = math.abs(f - resultFloor)
	Int resultCeiling = math.ceiling(f)
	if diffFloor < 0.5
		return resultFloor
	else
		return resultCeiling
	endif
endfunction

float function GetMultiplier()
	float mult = 1

	mult += (PlayerRef.GetBaseActorValue("Magicka") - 100) / 1000

	if PlayerRef.GetSitState() >= 3
		mult += 0.05
	endif
	;Check if player is in the College of Winterhold
	if PlayerRef.IsInLocation(WinterholdCollegeLocation)
		mult += 0.10
	endIf
	;Check if player is in the Arcanaeum
	if PlayerRef.IsInLocation(WinterholdCollegeArcanaeumLocation)
		mult += 0.15
	endIf
	Location currentLoc = PlayerRef.GetCurrentLocation()
	if currentLoc != None
		;Check if player is in an inn
		if currentLoc.HasKeyword(LocTypeInn)
			mult += 0.05
		endIf
		;Check if player is in an owned home
		if currentLoc.HasKeyword(LocTypePlayerHouse)
			mult += 0.10
		endIf
	endIf
	;Check if player is Rested or Well Rested
	if PlayerRef.HasMagicEffect(RestedSkillEffect)
		mult += 0.05
	elseif PlayerRef.HasMagicEffect(RestedWellSkillEffect)
		mult += 0.10
	endIf

	return mult
endfunction

int function getHoursToStudy(globalvariable gv_hours, bool isNewStudy = true)
	int hoursToStudy = 0
		if gv_hours.getValue() > 1440
			if FPerson.GetValue()
				hoursToStudy = FPStudyMonthsMessage.Show()
			else
				hoursToStudy = StudyMonthsMessage.Show()
			endif
		elseif gv_hours.getValue() > 48
			if FPerson.GetValue()
				hoursToStudy = FPStudyDaysMessage.Show( Round(gv_hours.getValue() / 24) )
			else
				hoursToStudy = StudyDaysMessage.Show( Round(gv_hours.getValue() / 24) )
			endif
		elseif isNewStudy
			if FPerson.GetValue()
				hoursToStudy = FPStudyStartMessage.Show(gv_hours.getValue())
			else
				hoursToStudy = StudyStartMessage.Show(gv_hours.getValue())
			endif
		else
			if FPerson.GetValue()
				hoursToStudy = FPStudyContinueMessage.Show(hoursStudiedTotal.getValue(), gv_hours.getValue())
			else
				hoursToStudy = StudyContinueMessage.Show(hoursStudiedTotal.getValue(), gv_hours.getValue())
			endif
		endif
	return hoursToStudy
endfunction

; [HoM] Study messages come translated from Heart of Magic (the panel's language,
; lang/*.json "hud.*" keys). "" is either notifications turned off (NotificationsOff
; says so) or a SpellLearning.pex without these natives (both read as ""/None): then
; asEnglish, the message as ISL wrote it, so an install mix never loses the message
Function HoMNotify(string asText, string asEnglish)
	if asText == ""
		if SpellLearning.NotificationsOff()
			return
		endif
		asText = asEnglish
	endif
	if asText != ""
		Debug.Notification(asText)
	endif
EndFunction
